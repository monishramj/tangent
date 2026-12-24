"""Docling adapter. PDF, PPTX and DOCX become one IR (JSON values and local figure paths)."""

import base64
import gc
import io
import math
import os
import re
import sys
import tempfile
from collections import defaultdict
from contextlib import redirect_stdout
from functools import lru_cache
from pathlib import Path

from .formula_fidelity import check_formula
from .limits import limit_torch, threads, wait_for_video, wait_until_cool
from .postprocess import strip_footers


def _pick_device(env):
    # "auto": Docling picks CUDA/MPS per model; the formula model (no MPS support) falls back to CPU on its own.
    # Forcing "mps" makes that model raise.
    return env or "auto"


@lru_cache(maxsize=1)
def _load_converter():
    from docling.datamodel.accelerator_options import AcceleratorOptions
    from docling.datamodel.base_models import InputFormat
    from docling.datamodel.pipeline_options import PdfPipelineOptions, TableFormerMode, TableStructureOptions
    from docling.document_converter import DocumentConverter, PdfFormatOption

    limit_torch()
    device = _pick_device(os.environ.get("TANGENT_DEVICE"))
    options = PdfPipelineOptions(
        do_formula_enrichment=False, generate_picture_images=True,
        do_table_structure=True, images_scale=2.0, do_ocr=False,
        table_structure_options=TableStructureOptions(mode=TableFormerMode.FAST),  # cheaper than ACCURATE
        accelerator_options=AcceleratorOptions(
            device=device,
            num_threads=threads(),
        ),
    )
    return DocumentConverter(format_options={InputFormat.PDF: PdfFormatOption(pipeline_options=options)})


def _unload():
    """Free the layout models (gigabytes); the next piece of the book loads them again."""
    _load_converter.cache_clear()
    gc.collect()
    torch = sys.modules.get("torch")
    if torch and torch.backends.mps.is_available():
        torch.mps.empty_cache()


OFFICE = {".pptx", ".docx"}


@lru_cache(maxsize=1)
def _load_office_converter():
    """PPTX/DOCX use Docling's OOXML reader (no layout or formula model)."""
    from docling.datamodel.base_models import InputFormat
    from docling.document_converter import DocumentConverter

    return DocumentConverter(allowed_formats=[InputFormat.PPTX, InputFormat.DOCX])


def _convert_office(path):
    from docling.datamodel.base_models import ConversionStatus

    result = _load_office_converter().convert(path)
    if result.status != ConversionStatus.SUCCESS:
        raise ValueError(f"conversion incomplete: {result.status}")
    return result.document


def _zip_file(path):
    with path.open("rb") as stream:
        return stream.read(4) == b"PK\x03\x04"


def _without_page_geometry(ir):
    """Office files have no PDF pages. Keep passage text; drop slide boxes, page anchors and formula crops."""
    formulas = ir.pop("formulas", None) or {}

    def fill(text):
        return FORMULA_TOKEN.sub(
            lambda m: f"$${formulas[m[1]]['orig']}$$" if m[1] in formulas and formulas[m[1]].get("orig") else "",
            text)

    if formulas:
        ir["sections"] = _map_strings(ir["sections"], fill)

    def walk(nodes):
        for node in nodes:
            node["anchors"] = []
            for passage in node.get("passages") or []:
                if isinstance(passage, dict):
                    passage["boxes"] = []
            for exercise in node.get("exercises") or []:
                if isinstance(exercise, dict):
                    exercise["anchors"] = []
            walk(node.get("children") or [])

    walk(ir.get("sections") or [])
    return ir


def _convert_pdf(path, pages=None):
    from docling.datamodel.base_models import ConversionStatus

    result = _load_converter().convert(path, **({"page_range": pages} if pages else {}))
    if result.status != ConversionStatus.SUCCESS:
        raise ValueError(f"PDF conversion incomplete: {result.status}")
    return result.document


EXERCISE_HEADING = re.compile(
    r"\b(exercises?|review questions?|practice problems?|activit(?:y|ies)|check yourself|self[- ]check|"
    r"checkpoints?|quick check|try it|participation activit(?:y|ies)|challenge activit(?:y|ies)|problems|questions)\b", re.I)


def pdf_info(params):
    if not isinstance(params, dict) or not isinstance(params.get("path"), str) or not params["path"].strip():
        raise ValueError("path must be a non-empty local PDF path")
    import pypdfium2

    pdf = pypdfium2.PdfDocument(str(Path(params["path"]).expanduser().resolve(strict=True)))
    try:
        result = {"pages": len(pdf)}
        if params.get("scan"):
            result["scanned"] = _scanned(pdf)
        if params.get("preview") and len(pdf):
            page = pdf[0]
            bitmap = page.render(scale=0.35)
            try:
                output = io.BytesIO()
                bitmap.to_pil().save(output, format="PNG")
                result["thumbnailUrl"] = "data:image/png;base64," + base64.b64encode(output.getvalue()).decode("ascii")
            finally:
                bitmap.close()
                page.close()
        return result
    finally:
        pdf.close()


def _scanned(pdf, sample=5, min_chars=25):
    """No usable text layer on the first pages: a scan or photographed notes (handwriting needs vision, not OCR)."""
    n = min(len(pdf), sample)
    if not n:
        return False
    chars = 0
    for i in range(n):
        page = pdf[i]
        text = page.get_textpage()
        try:
            chars += len("".join(text.get_text_range().split()))
        finally:
            text.close()
            page.close()
    return chars / n < min_chars


def _assets_root():
    return Path(__file__).resolve().parents[1] / ".ingest"


def _join_documents(documents, first_page):
    from docling_core.types.doc import ContentLayer, DoclingDocument

    document = DoclingDocument.concatenate(documents)
    # concatenate rebases to page 1; range ingests must retain original PDF anchors.
    offset = first_page - 1
    if offset:
        document.pages = {n + offset: page.model_copy(update={"page_no": n + offset})
                          for n, page in document.pages.items()}
        for item, _ in document.iterate_items(included_content_layers=set(ContentLayer)):
            for prov in item.prov:
                prov.page_no += offset
    return document


def ingest_pdf(params, progress=lambda value: None):
    if not isinstance(params, dict):
        raise ValueError("params must be an object")
    value = params.get("path")
    if not isinstance(value, str) or not value.strip():
        raise ValueError("path must be a non-empty local PDF path")
    path = Path(value).expanduser().resolve(strict=True)
    if not path.is_file():
        raise ValueError("path must be a local file")
    office = path.suffix.lower() in OFFICE
    if office:
        if not _zip_file(path):
            raise ValueError("path must be a PowerPoint or Word file")
    elif path.suffix.lower() != ".pdf":
        raise ValueError("path must be a PDF, PowerPoint, or Word file")
    else:
        with path.open("rb") as stream:
            if not stream.read(1024).lstrip().startswith(b"%PDF-"):
                raise ValueError("path must contain a PDF")
    pages = params.get("pages")
    if office and pages is not None:
        raise ValueError("pages applies to PDFs only")
    if pages is not None:
        if (not isinstance(pages, list) or len(pages) != 2 or any(type(p) is not int for p in pages)
                or not 1 <= pages[0] <= pages[1]):
            raise ValueError("pages must be [first, last], 1-based and ascending")
        pages = tuple(pages)
    assets_dir = params.get("assets_dir")
    if assets_dir is not None and (not isinstance(assets_dir, str) or not os.path.isabs(assets_dir)):
        raise ValueError("assets_dir must be an absolute path")
    # Model diagnostics must never become JSON-lines responses.
    with redirect_stdout(sys.stderr):
        def for_video(completed, total):
            wait_for_video(paused=lambda: progress({"completed": completed, "total": total, "paused": True, "video": True}), free=_unload)
        if office:
            for_video(0, 0)
            document = _convert_office(path)
        else:
            total_pages = pdf_info({"path": str(path)})["pages"]
            first, last = pages or (1, total_pages)
            if last > total_pages:
                raise ValueError("pages exceed PDF page count")
            total = last - first + 1
            documents = []
            def report(completed, paused=False):
                progress({"completed": completed, "total": total, "paused": paused})
            report(0)
            for start in range(first, last + 1, 20):
                for_video(start - first, total)
                wait_until_cool(paused=lambda: report(start - first, True))
                end = min(start + 19, last)
                documents.append(_convert_pdf(path, (start, end)))
                report(end - first + 1)
            wait_until_cool(paused=lambda: report(total, True))
            document = _join_documents(documents, first)
        if assets_dir is not None:
            assets = Path(assets_dir)
            assets.mkdir(parents=True, exist_ok=True)
        else:
            root = _assets_root()
            root.mkdir(parents=True, exist_ok=True)
            assets = Path(tempfile.mkdtemp(prefix="pdf-", dir=root))
        ir = document_to_ir(document, assets, None if office else path)
        from .outline import landscape, tidy
        ir = tidy(ir, path, not office and landscape(path))
        return _without_page_geometry(ir) if office else ir


def _line_key(line):
    return re.sub(r"\d+", "#", " ".join(line.casefold().split()))


def _repeated_margins(document, items):
    occurrences = defaultdict(set)
    candidates = defaultdict(set)
    for item in items:
        for prov in item.prov:
            page = document.pages.get(prov.page_no)
            if page is None or not page.size.height:
                continue
            bbox = prov.bbox.to_top_left_origin(page_height=page.size.height)
            if bbox.b <= page.size.height * .15 or bbox.t >= page.size.height * .85:
                for line in getattr(item, "text", "").splitlines():
                    if line.strip():
                        key = _line_key(line)
                        occurrences[key].add(prov.page_no)
                        candidates[item.self_ref].add(key)
    minimum = max(2, math.ceil(len(document.pages) / 2))
    repeated = {line for line, pages in occurrences.items() if len(pages) >= minimum}
    return {ref: lines & repeated for ref, lines in candidates.items()}


def _boxes(document, item):
    """One box per provenance entry: [x0, y0, x1, y1] as page fractions, top-left origin."""
    boxes = []
    for prov in item.prov:
        page = document.pages.get(prov.page_no)
        if page is None or not page.size.width or not page.size.height:
            continue
        b = prov.bbox.to_top_left_origin(page_height=page.size.height)
        x0, x1 = sorted((b.l, b.r))
        y0, y1 = sorted((b.t, b.b))
        w, h = page.size.width, page.size.height
        box = [round(min(1.0, max(0.0, v)), 4) for v in (x0 / w, y0 / h, x1 / w, y1 / h)]
        boxes.append({"page": prov.page_no, "bbox": box})
    return boxes


def document_to_ir(document, assets, pdf_path=None):
    from docling_core.transforms.serializer.markdown import MarkdownDocSerializer
    from docling_core.types.doc import ContentLayer

    # Work on a copy: callers can reuse their Docling result unchanged.
    document = document.model_copy(deep=True)
    items = [item for item, _ in document.iterate_items(included_content_layers=set(ContentLayer))]
    repeated = _repeated_margins(document, items)
    for item in document.texts:
        item.text = "\n".join(line for line in item.text.splitlines()
                              if _line_key(line) not in repeated.get(item.self_ref, set()))
    serializer = MarkdownDocSerializer(doc=document)
    captions = {ref.cref for item in items for ref in getattr(item, "captions", [])}
    sections, stack = [], []
    exercise = None
    figure_count = 0
    passage_count = 0
    formulas = {}  # n -> {page, bbox, orig}: undecoded formulas, filled in later by enrich_formulas

    def section(title, level):
        nonlocal exercise
        while stack and stack[-1]["level"] >= level:
            stack.pop()
        node = {"id": f"section-{len(all_sections) + 1}", "title": title, "level": level,
                "markdown": "", "figures": [], "exercises": [], "anchors": [], "children": [],
                "passages": []}
        (stack[-1]["children"] if stack else sections).append(node)
        stack.append(node)
        all_sections.append(node)
        exercise = None
        return node

    all_sections = []
    for item in items:
        label = item.label.value
        if (label in {"page_header", "page_footer"} or item.content_layer == ContentLayer.FURNITURE
                or item.self_ref in captions):
            continue
        pending = label == "formula" and not item.text.strip()
        if hasattr(item, "text") and not item.text.strip() and not (pending and (item.orig or "").strip()):
            continue
        if label in {"section_header", "title"}:
            current = section(item.text, getattr(item, "level", 1))
        else:
            current = stack[-1] if stack else section(document.name, 0)

        anchors = [{"page": page} for page in sorted({p.page_no for p in item.prov})]
        for ancestor in stack:
            ancestor["anchors"] = [{"page": p} for p in sorted(
                {a["page"] for a in ancestor["anchors"] + anchors})]

        if label in {"section_header", "title"}:
            continue
        if label == "picture":
            figure_count += 1
            figure_id = f"figure-{figure_count}"
            image = item.get_image(document)
            if image is None:
                print(f"warning: Docling did not extract an image for {figure_id}; skipping", file=sys.stderr)
                continue
            assets.mkdir(parents=True, exist_ok=True)
            image_path = (assets / f"{figure_id}.png").resolve()
            image.save(image_path)
            caption = item.caption_text(document)
            current["figures"].append({"id": figure_id, "caption": caption, "image_path": str(image_path)})
            markdown = f"![{caption}]({image_path.as_uri()})"
        elif pending:
            boxes = _boxes(document, item)
            n = str(len(formulas) + 1)
            formulas[n] = {**(boxes[0] if boxes else {"page": 0, "bbox": [0, 0, 0, 0]}), "orig": item.orig.strip()}
            markdown = formula_token(n)
        else:
            markdown = serializer.serialize(item=item).text.strip()
        if not markdown:
            continue
        current["markdown"] += ("\n\n" if current["markdown"] else "") + markdown
        passage_count += 1
        current["passages"].append({"id": f"p{passage_count}", "markdown": markdown, "boxes": _boxes(document, item)})

        if any(EXERCISE_HEADING.search(s["title"]) for s in stack):
            if (exercise is None or getattr(item, "enumerated", False)
                    or re.match(r"^\s*\d+[.)]\s", getattr(item, "text", ""))):
                exercise = {"id": f"{current['id']}-exercise-{len(current['exercises']) + 1}",
                            "markdown": "", "anchors": []}
                current["exercises"].append(exercise)
            exercise["markdown"] += ("\n\n" if exercise["markdown"] else "") + markdown
            for anchor in anchors:
                if anchor not in exercise["anchors"]:
                    exercise["anchors"].append(anchor)
    from .postprocess import postprocess
    return postprocess({"sections": sections, **({"formulas": formulas} if formulas else {})}, pdf_path)


def list_sections(params):
    if not isinstance(params, dict) or not isinstance(params.get("ir"), dict):
        raise ValueError("ir must be an object with a sections array")
    flat = []

    def visit(nodes):
        if not isinstance(nodes, list):
            raise ValueError("sections and children must be arrays")
        for node in nodes:
            if (not isinstance(node, dict)
                    or any(not isinstance(node.get(key), str) for key in ("id", "title"))
                    or type(node.get("level")) is not int or node["level"] < 0
                    or not isinstance(node.get("anchors"), list)):
                raise ValueError("invalid IR section")
            if any(not isinstance(a, dict) or type(a.get("page")) is not int or a["page"] < 1
                   for a in node["anchors"]):
                raise ValueError("invalid page anchor")
            flat.append({key: node[key] for key in ("id", "title", "level", "anchors")})
            visit(node.get("children", []))

    visit(params["ir"].get("sections"))
    return flat


def section_text(params_or_ir, section_id=None):
    """Own markdown of a section plus all descendants', in document order."""
    if section_id is None:  # RPC form: {"ir": ..., "id": ...}
        params_or_ir, section_id = params_or_ir.get("ir"), params_or_ir.get("id")
    if not isinstance(params_or_ir, dict) or not isinstance(params_or_ir.get("sections"), list):
        raise ValueError("ir must be an object with a sections array")

    def find(nodes):
        for n in nodes:
            if n["id"] == section_id or section_id in n.get("merged", []):
                return n
            if (hit := find(n.get("children", []))):
                return hit

    def texts(n):
        yield n["markdown"]
        for c in n.get("children", []):
            yield from texts(c)

    node = find(params_or_ir["sections"])
    if node is None:
        raise ValueError(f"unknown section: {section_id}")
    return strip_footers("\n\n".join(t for t in texts(node) if t))


def repair_sections(params):
    """Bring an outline saved by an older version up to date."""
    import copy
    from .outline import landscape, tidy
    from .postprocess import pdf_outline, postprocess
    list_sections(params)
    if not isinstance(params.get("path"), str):
        raise ValueError("path must be a PDF path")
    result, path = copy.deepcopy(params["ir"]), params["path"]
    if not result.get("outline_version") and not any(n.get("children") for n in result["sections"]) and pdf_outline(path):
        result = postprocess(result, path)
    result = tidy(result, path, path.lower().endswith(".pdf") and landscape(path))
    list_sections({"ir": result})
    return result


FORMULA_TOKEN = re.compile(r"⟨formula (\d+)⟩")


def formula_token(n):
    return f"⟨formula {n}⟩"


def _map_strings(value, fn):
    if isinstance(value, str):
        return fn(value)
    if isinstance(value, list):
        return [_map_strings(v, fn) for v in value]
    if isinstance(value, dict):
        return {k: _map_strings(v, fn) for k, v in value.items()}
    return value


def splice_formulas(ir, wanted, latex):
    """Check and replace selected formulas on every source surface, including exercises."""
    replacements, fidelity = {}, dict(ir.get("formula_fidelity", {}))
    disagreements = 0
    for n, formula in wanted.items():
        replacement, status, reasons = check_formula(latex.get(n, ""), formula["orig"])
        replacements[n] = replacement
        fidelity[n] = {"fidelity": status, "reasons": reasons}
        if reasons:
            disagreements += 1
            print(f"formula {n}: {status}: {', '.join(reasons)}", file=sys.stderr)

    sections = _map_strings(ir["sections"], lambda t: FORMULA_TOKEN.sub(
        lambda m: replacements.get(m[1], m[0]), t))
    rest = {n: f for n, f in ir.get("formulas", {}).items() if n not in wanted}
    out = {k: v for k, v in ir.items() if k != "formulas"}
    out["sections"] = sections
    out["formula_fidelity"] = fidelity
    out["formula_disagreements"] = ir.get("formula_disagreements", 0) + disagreements
    return {**out, "formulas": rest} if rest else out


def enrich_formulas(params):
    """Put formulas read from the page pictures ({number: LaTeX}) into the IR, each checked against the PDF's text."""
    if (not isinstance(params, dict) or not isinstance(params.get("ir"), dict) or not isinstance(params.get("latex"), dict)
            or any(not isinstance(v, str) for v in params["latex"].values())):
        raise ValueError("params must be {ir, latex}")
    ir, latex = params["ir"], params["latex"]
    wanted = {n: f for n, f in (ir.get("formulas") or {}).items() if n in latex}
    return splice_formulas(ir, wanted, latex) if wanted else ir
