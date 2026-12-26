"""Whole-book ingest leaves formulas as tokens; enrich_formulas puts in the ones that were read."""
import pytest
from docling_core.types.doc import BoundingBox, CoordOrigin, DoclingDocument, DocItemLabel, ProvenanceItem, Size

from tangent_sidecar import ingest


def doc_with(formulas):
    doc = DoclingDocument(name="Notes")
    for page in (1, 2):
        doc.add_page(page_no=page, size=Size(width=600, height=800))

    def prov(page, y):
        return ProvenanceItem(page_no=page, charspan=(0, 0), bbox=BoundingBox(
            l=100, t=y, r=500, b=y + 40, coord_origin=CoordOrigin.TOPLEFT))

    doc.add_heading(text="One", level=1, prov=prov(1, 10))
    doc.add_text(label=DocItemLabel.TEXT, text="Before.", prov=prov(1, 100))
    doc.add_text(label=DocItemLabel.FORMULA, text=formulas[0], orig="x 2 + y", prov=prov(1, 200))
    doc.add_heading(text="Two", level=1, prov=prov(2, 10))
    doc.add_text(label=DocItemLabel.FORMULA, text=formulas[1], orig="a b", prov=prov(2, 300))
    return doc


def test_ingest_tokens_then_enrich_only_requested(tmp_path):
    ir = ingest.document_to_ir(doc_with(["", ""]), tmp_path)
    one, two = ir["sections"]
    assert ingest.formula_token("1") in one["markdown"] and ingest.formula_token("2") in two["markdown"]
    assert set(ir["formulas"]) == {"1", "2"}

    out = ingest.enrich_formulas({"ir": ir, "latex": {"1": "x^2+y"}})
    assert out["formula_fidelity"]["1"]["fidelity"] == "verified"
    assert out["formula_disagreements"] == 0
    assert "$$x^2+y$$" in out["sections"][0]["markdown"]
    assert "$$x^2+y$$" in out["sections"][0]["passages"][-1]["markdown"]
    assert ingest.formula_token("2") in out["sections"][1]["markdown"]  # untouched until its own video
    assert set(out["formulas"]) == {"2"}

    # One that could not be read falls back to the text layer; nothing left pending afterwards.
    done = ingest.enrich_formulas({"ir": out, "latex": {"2": ""}})
    assert done["formula_fidelity"]["2"]["fidelity"] == "fallback"
    assert done["formula_disagreements"] == 1
    assert "a b" in done["sections"][1]["markdown"] and "formulas" not in done
    assert ingest.enrich_formulas({"ir": done, "latex": {"2": "x"}}) is done
    for bad in ({"ir": ir}, {"ir": ir, "latex": {"1": 2}}):
        with pytest.raises(ValueError):
            ingest.enrich_formulas(bad)


def test_pdf_maths_letters_match_latex():
    from tangent_sidecar.formula_fidelity import check_formula
    for decoded, orig, expected in [
        (r"H_0: \mu_A - \mu_B \le \Delta_0", "𝐻0 : 𝜇𝐴 -𝜇𝐵 ≤Δ0", "verified"),
        (r"\text{Bias}(\hat{\theta}) = E[\hat{\theta}] - \theta.", "Bias( ˆ 𝜃) = 𝐸[ ˆ 𝜃] - 𝜃.", "verified"),
        (r"n=\frac{1}{2}", "𝑛= 1 2", "verified"),
        (r"n=\frac{2}{1}", "𝑛= 1 2", "fallback"),
        (r"\sigma=6.4", "𝜎=64", "fallback"),
        (r"H_0: \mu \ge 63", "𝐻0 : 𝜇 ≤ 63", "fallback"),
        ("x = 2", "x ≠ 2", "fallback"),
        (r"n = 67.77 \Rightarrow n^* = 68", "𝑛 = 67.77 ⇒ 𝑛 ∗ = 68", "verified"),
        (r"\sigma = 8.5^\circ C", "𝜎 = 8.5°𝐶", "verified"),
    ]:
        assert check_formula(decoded, orig)[1] == expected, (decoded, orig)


def test_recorded_formula_decodes():
    import json
    from pathlib import Path
    from tangent_sidecar.formula_fidelity import check_formula

    examples = json.loads((Path(__file__).parent / "fixtures/formula_decodes.json").read_text())["examples"]
    assert len(examples) == 10
    for example in examples:
        replacement, fidelity, reasons = check_formula(example["decoded"], example["orig"])
        n = example["id"].split()[0]
        if n in {"1", "8", "18"}:
            assert fidelity == "verified", (n, reasons)
            assert replacement.startswith("$$")
        else:
            assert fidelity == "fallback", (n, reasons)
        if n == "11":
            assert "numbers" in reasons and "0.9332" in replacement and "0.932 " not in replacement
        if n == "22":
            assert "symbols" in reasons and r"\bar" in replacement
        if n == "28":
            assert "malformed LaTeX" in reasons
        if n in {"3", "4"}:
            assert "8 1" not in replacement and "81" in replacement


def test_formula_fidelity_cases():
    from tangent_sidecar.formula_fidelity import check_formula
    cases = [
        (r"x_{new}=64", r"x_{new}=64", "verified"),
        (r"x=64", r"x_{new}=64", "fallback"),
        (r"x=64", r"x^2=64", "fallback"),
        (r"x=64", "x̂=64", "fallback"),
        (r"x=64", "x̄=64", "fallback"),
        (r"x=64", "x₂=64", "fallback"),
        (r"x=64", "x²=64", "fallback"),
        (r"x=64", "x≤64", "fallback"),
        (r"xy=64", "x/y=64", "fallback"),
        (r"x=64", "x=64%", "fallback"),
        (r"x=64", "x!=64", "fallback"),
        (r"x={64", "x=64", "fallback"),
        ("x=64\\", "x=64", "fallback"),
        (r"\sqrt{ }", "✓", "fallback"),
        (r"x=64", "", "unverified"),
        (r"x=64", "�64", "unverified"),
        (r"x=64", "\ue00064", "unverified"),
        (r"x=64", "(cid:99)64", "unverified"),
        (r"x=64", "x=6\x00", "unverified"),
        ("x=64", "x=-64", "fallback"),
        ("x=64+64", "x=64", "fallback"),
    ]
    for decoded, orig, expected in cases:
        replacement, fidelity, reasons = check_formula(decoded, orig)
        assert fidelity == expected, (decoded, orig, reasons)
        if fidelity == "unverified":
            assert not any(c.isdigit() for c in replacement)
    assert check_formula(r"x=6 4", "x=64") == ("$$x=64$$", "verified", [])
    assert check_formula("p=1 . 0 0", "p=1.00") == ("$$p=1.00$$", "verified", [])
    correct = r"x^2+\hat{y}=64"
    assert check_formula(correct, correct) == (f"$${correct}$$", "verified", [])


def test_fidelity_splices_all_surfaces_and_counts(capsys):
    token = ingest.formula_token("1")
    ir = {"sections": [{"id": "s", "markdown": token, "passages": [{"markdown": token}],
                        "exercises": [{"markdown": token}], "children": []}],
          "formulas": {"1": {"orig": "�64"}}}
    out = ingest.splice_formulas(ir, ir["formulas"], {"1": "x=64"})
    assert out["formula_fidelity"]["1"]["fidelity"] == "unverified"
    assert out["formula_disagreements"] == 1
    assert "unverified" in capsys.readouterr().err
    assert "64" not in str(out["sections"])
    assert "64" not in ingest.section_text(out, "s")
    assert "�64" == ir["formulas"]["1"]["orig"]
    out["formulas"] = {"2": {"orig": "p=0.8413"}}
    done = ingest.splice_formulas(out, out["formulas"], {"2": "p=0.813"})
    assert done["formula_disagreements"] == 2
    assert done["formula_fidelity"]["2"]["fidelity"] == "fallback"
    assert done["formula_fidelity"]["1"]["fidelity"] == "unverified"
