"""Turn whatever was read (a book, a slide deck, exported notes) into an outline a student would write:
one entry per topic. Headings that name no topic are folded into the entry before them; their text stays.
Every entry keeps the ids it swallowed in "merged", so videos made earlier still find their place."""

import re
from collections import Counter

VERSION = 2
OFFICE_SLIDES = re.compile(r"\.(pptx?|odp|key)$", re.I)
SLIDE = re.compile(r"\s*slide\s+\d+\s*(?:[:.–-]\s*)?", re.I)
NUMBER_ONLY = re.compile(r"[\s\d.()#:/–-]*")
LEAD_NUMBER = re.compile(r"\s*\d{1,2}\s*[.:)–-]?\s+(?=\D)")
DOTTED = re.compile(r"\s*(?:(?:chapter|section|unit|part)\s+)?\d{1,3}(?:\.\d{1,3})+\.?(?:\s|:|$)", re.I)
CHAPTER = re.compile(r"\s*(?:chapter|unit|part|module|week|lecture|lesson)\s+(?:\d+|[ivxlc]+)\b", re.I)
# Slides that hold no lesson. Their text is left out: it is a list of the other slides, thanks, or template credits.
EMPTY_SLIDE = re.compile(
    r"(?:table of )?contents?|agenda|outline|road ?map|today|we.?re done.*|thanks?\b.*|thank you.*|(?:any )?questions\W*|q ?& ?a|the end|credits|"
    r"references|bibliography|note: slides? .*|announcements?|resources|alternative resources|icon pack|fonts.*|instructions for use", re.I)
# Headings a textbook repeats in every section; they say what the block is, not what it is about.
LABEL = re.compile(
    r"(?:reset|part \([a-z]\).*|animation (?:content|captions?)|describe this figure.*|show answer|static figure|road ?map|slides|start|elaboration|note|notes|hint|tip|"
    r"check your understanding|the big picture|participation activity|challenge activity|table \d.*|figure \d.*|memory reference|feedback\??|"
    r"learning objectives?|key takeaways.*)\W*", re.I)
EXAMPLE = re.compile(r"(?:more )?(?:worked )?(?:examples?|solutions?|answers?|exercises?|practice|demo|quiz|questions?)\b|.*\bexamples?\W*$", re.I)
AGAIN = re.compile(r"(?:\s*\((?:part\s*)?(?:cont(?:inued|['’.]?d)?\.?|\d+(?:\s*(?:/|of)\s*\d+)?|[ivx]+)\)|[\s,–-]+(?:part\s*)?(?:cont(?:inued|['’.]?d)\.?|\d+(?:\s*(?:/|of)\s*\d+)?|[ivx]+))\s*$", re.I)
CODE = re.compile(r"//|[{}<>=;]{1}|\b[a-z]{2,6}\s+[xrf]\d+,|\[\w+\s*,|0x[0-9a-f]+,", re.I)
IMAGE = re.compile(r"!\[[^\]]*\]\([^)]*\)")


def clean_title(title):
    """"start equation" is how some PDFs spell out a formula; "ofThe" lost its space at a line break."""
    title = re.sub(r"\s*\b(?:start|end) equation\b", "", title)
    return re.sub(r"\b(and|or|of|the|for|to|in|with|is|by|on)(?=[A-Z][a-z])", r"\1 ", title).strip()


def norm(text):
    return " ".join(re.findall(r"[^\W_]+", text.lower()))


def base(title):
    """'Directed Graph (2)' and 'Directed Graph, cont.' are both about 'directed graph'."""
    while (cut := AGAIN.sub("", title)) != title and cut.strip():
        title = cut
    return norm(title)


def plain(markdown):
    return " ".join(IMAGE.sub("", markdown).split())


def _fold(host, node, text=True):
    """Put `node` inside `host`. Its heading stays as bold text when it says something."""
    host.setdefault("merged", []).extend([node["id"], *node.get("merged", [])])
    if not text:
        return
    title = node["title"].strip()
    if title and not NUMBER_ONLY.fullmatch(title) and norm(title) != norm(host["title"]) and not SLIDE.match(title):
        host["markdown"] += ("\n\n" if host["markdown"] else "") + f"**{title}**"
    if node["markdown"]:
        host["markdown"] += ("\n\n" if host["markdown"] else "") + node["markdown"]
    for key in ("passages", "figures", "exercises"):
        if node.get(key):
            host[key] = [*host.get(key, []), *node[key]]
    if node.get("needs_math_check"):
        host["needs_math_check"] = True
    host["anchors"] = [{"page": p} for p in sorted({a["page"] for a in host["anchors"] + node["anchors"]})]


def _flatten(nodes):
    for n in nodes:
        kids, n["children"] = n["children"], []
        yield n
        yield from _flatten(kids)


def _nest(flat):
    roots, stack = [], []
    for n in flat:
        while stack and stack[-1]["level"] >= n["level"]:
            stack.pop()
        (stack[-1]["children"] if stack else roots).append(n)
        stack.append(n)
    for n in reversed(flat):
        n["anchors"] = [{"page": p} for p in sorted({a["page"] for m in [n, *n["children"]] for a in m["anchors"]})]
    return roots


def _drop_running_lines(flat):
    """A name, course code or date printed on every page is not part of the text."""
    seen = Counter(line for n in flat for line in {p.strip() for p in n["markdown"].split("\n\n")})
    running = {line for line, times in seen.items() if times >= 6 and 12 <= len(line) <= 80
               and not re.match(r"[!|>$#*\-\d⟨]", line) and not re.search(r"[.?!:=$]$|\\", line)}
    if not running:
        return
    for n in flat:
        for line in running:
            n["title"] = " ".join(n["title"].replace(line, "").split()) if n["title"].strip() != line else ""
        n["markdown"] = "\n\n".join(p for p in n["markdown"].split("\n\n") if p.strip() not in running)
        if "passages" in n:
            n["passages"] = [p for p in n["passages"] if p["markdown"].strip() not in running]


def is_deck(flat, path, landscape=False):
    if OFFICE_SLIDES.search(str(path or "")):
        return True
    top = [n for n in flat if n["level"] == min(m["level"] for m in flat if m["level"] > 0)] if any(n["level"] > 0 for n in flat) else []
    return bool(top) and (landscape or sum(bool(SLIDE.match(n["title"])) for n in top) * 2 > len(top))


def _slides(flat):
    """One node per slide, named by its first heading that says something, and whether it opens a part."""
    out, page = [], None
    paged = any(n["anchors"] for n in flat)
    for n in flat:
        at = min((a["page"] for a in n["anchors"]), default=None)
        if paged and out and at == page:
            out[-1].append(n)
        else:
            out.append([n])
        page = at
    slides, part = [], False
    for nodes in out:
        host, names = nodes[0], [SLIDE.sub("", n["title"], count=1).strip() for n in nodes]
        numbered = bool(names[0]) and bool(NUMBER_ONLY.fullmatch(names[0]))
        real = [t for t in names if t and not NUMBER_ONLY.fullmatch(t)]
        said = next((t for t in real if len(t.split()) <= 12), real[0] if real else "").rstrip(" :")
        host["title"] = LEAD_NUMBER.sub("", said).strip() if numbered or part else said
        for n in nodes[1:]:
            _fold(host, n)
        if not host["title"]:  # "01" alone: the next heading is that part's name
            part = numbered
            if slides:
                _fold(slides[-1][0], host)
            continue
        slides.append((host, numbered or part))
        part = False
    return slides


def _deck(flat):
    slides = _slides(flat)
    if not slides:
        return flat
    cover = norm(slides[0][0]["title"])
    groups, before = [], []  # each group: [the slide that opens it or None, its topics]
    for i, (slide, opens) in enumerate(slides):
        title = slide["title"]
        text = plain(slide["markdown"])
        empty = EMPTY_SLIDE.fullmatch(title) or (i == len(slides) - 1 and i > 1 and (len(text) < 60 or "slidesgo" in text.lower()))
        if empty or (i == 0 and len(slides) > 2 and len(text) < 200):
            last = groups[-1][1][-1] if groups and groups[-1][1] else None
            if last:
                _fold(last, slide, text=False)
            else:
                before.append(slide)
            continue
        if opens:
            if groups and groups[-1][0] and not groups[-1][1] and base(groups[-1][0]["title"]) == base(title):
                _fold(groups[-1][0], slide)
            else:
                groups.append([slide, []])
            continue
        if not groups:
            groups.append([None, []])
        topics = groups[-1][1]
        host, name = topics[-1] if topics else None, base(title)
        about = set(name.split())
        if host and (about <= set(host["topic"].split()) or name.startswith(host["topic"] + " ") or EXAMPLE.match(AGAIN.sub("", title))
                     or CODE.search(title) or len(title.split()) > 12):
            _fold(host, slide)
        else:
            slide["topic"], slide["title"] = name, AGAIN.sub("", title).strip() or title
            topics.append(slide)
    out = []
    parts = [g for g in groups if g[0]]
    for opener, topics in groups:
        if opener and not topics:  # a part of one slide
            opener["topic"], topics = base(opener["title"]), [opener]
            opener = None
        if opener and len(parts) > 1:
            opener["level"] = 1
            out.append(opener)
        elif opener:
            _fold(topics[0], opener)
        for t in topics:
            t["level"] = 2 if opener and len(parts) > 1 else 1
            out.append(t)
    if not out:
        return [s for s, _ in slides]
    for slide in before:
        _fold(out[0], slide, text=norm(slide["title"]) == cover)
    for n in out:
        n.pop("topic", None)
    return out


def _document(flat):
    out, under, twice = [], [], Counter()
    parents = []
    for n in flat:  # how often a heading comes back inside one parent
        while under and under[-1]["level"] >= n["level"]:
            under.pop()
        parents.append(id(under[-1]) if under else 0)
        twice[parents[-1], norm(n["title"])] += 1
        under.append(n)
    for n, parent in zip(flat, parents):
        title = n["title"].strip()
        solid = DOTTED.match(title) or CHAPTER.match(title)
        noise = not solid and (
            not title or NUMBER_ONLY.fullmatch(title) or LABEL.fullmatch(title) or CODE.search(title)
            or title.endswith((":", ",", ";")) or re.match(r"\(|[a-z]{2,}\s", title) or (len(title.split()) > 14 and title.endswith((".", "?", "!")))
            or (twice[parent, norm(title)] > 1 and n["level"] > 1))
        if noise and out:
            _fold(out[-1], n)
        else:
            out.append(n)
    return out


def landscape(pdf_path):
    """Slides are wide; books and notes are tall."""
    try:
        import pypdfium2
        pdf = pypdfium2.PdfDocument(str(pdf_path))
        try:
            sizes = [pdf[i].get_size() for i in range(min(len(pdf), 8))]
        finally:
            pdf.close()
        return bool(sizes) and sum(w > h * 1.2 for w, h in sizes) * 2 > len(sizes)
    except Exception:
        return False


def tidy(ir, path=None, landscape=False):
    """Works on a fresh reading and on one saved by an older version."""
    flat = list(_flatten(ir["sections"]))
    if ir.get("transcribed") or not flat:
        return {**ir, "sections": _nest(flat), "outline_version": VERSION}
    _drop_running_lines(flat)
    for n in flat:
        n["title"] = clean_title(n["title"])
    kept = _deck(flat) if is_deck(flat, path, landscape) else _document(flat)
    return {**ir, "sections": _nest(kept), "outline_version": VERSION}
