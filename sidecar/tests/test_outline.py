import copy

from tangent_sidecar.ingest import repair_sections, section_text
from tangent_sidecar.outline import VERSION, tidy


def node(title, text="", page=None, level=1, children=(), nid=None):
    node.n += 1
    return {"id": nid or f"s{node.n}", "title": title, "level": level, "markdown": text, "figures": [], "exercises": [],
            "anchors": [{"page": page}] if page else [], "children": list(children)}


node.n = 0


def shape(nodes):
    return [(n["title"], shape(n["children"])) if n["children"] else n["title"] for n in nodes]


LONG = "A sentence that explains the idea of this slide in enough words to count as a lesson. " * 2


def deck():
    slides = [("Slide 1: Directed Graph", "Directed Graph", "CS 1"), ("Slide 2: Note: Slides complement class", "Note: Slides complement class", ""),
              ("Slide 3: Table of Contents", "Overview", "Terms"), ("Slide 4: 01", "01 Overview", "Terms"),
              ("Slide 5: Directed Graph (1)", "Directed Graph (1)", LONG), ("Slide 6: Directed Graph (2)", "Directed Graph (2)", "Paths."),
              ("Slide 7: Example: Matrix", "Example: Matrix", "| a |"), ("Slide 8: 02", "02 Reachability", "Reaching"),
              ("Slide 9: Strong Connectivity", "Strong Connectivity", LONG), ("Slide 10: Strong Connectivity Example", "Strong Connectivity Example", "See."),
              ("Slide 11: We’re Done", "We're Done", "Do you have any questions? Slidesgo")]
    return {"outline_version": 1, "sections": [node(a, "", i, children=[node(b, text, i, 2)]) for i, (a, b, text) in enumerate(slides, 1)]}


def test_a_deck_becomes_its_topics():
    ir = deck()
    out = tidy(copy.deepcopy(ir), "deck.pdf")
    assert out["outline_version"] == VERSION
    assert shape(out["sections"]) == [("Overview", ["Directed Graph"]), ("Reachability", ["Strong Connectivity"])]
    topic = out["sections"][0]["children"][0]
    assert "Paths." in topic["markdown"] and "**Example: Matrix**" in topic["markdown"]
    assert [a["page"] for a in topic["anchors"]][-3:] == [5, 6, 7]
    every = {i for n in ir["sections"] for i in (n["id"], n["children"][0]["id"])}
    kept = {i for p in out["sections"] for n in (p, *p["children"]) for i in (n["id"], *n.get("merged", []))}
    assert kept == every, "a video made for any old slide still finds its place"
    # An old id still gives the text of the topic it went into.
    assert "Paths." in section_text(out, ir["sections"][5]["id"])


def test_powerpoint_headings_without_pages():
    ir = {"sections": [node(t, x) for t, x in [("Union-Find", ""), ("Table of Contents", "a"), ("01", ""), ("02", ""), ("01", ""), ("Quick-Find", ""),
                                               ("Idea", LONG), ("02", ""), ("Quick-Union", ""), ("Trees", LONG), ("Trees, cont.", "more"), ("Thank you!", "")]]}
    assert shape(tidy(ir, "x.pptx")["sections"]) == [("Quick-Find", ["Idea"]), ("Quick-Union", ["Trees"])]


def test_a_deck_without_parts_is_a_plain_list():
    ir = {"sections": [node("Path Compression", LONG, 1), node("Path Compression (2)", "x", 2), node("Weighted Union", LONG, 3)]}
    assert shape(tidy(copy.deepcopy(ir), "deck.pdf", True)["sections"]) == ["Path Compression", "Weighted Union"]


def test_textbook_labels_fold_into_their_section_and_text_stays():
    ir = {"sections": [node("5.2 Memory technologies", "Four kinds.", 1, 2, [
        node("Animation content:", "A pyramid.", 1, 3), node("SRAM technology", "Fast.", 2, 3), node("Elaboration", "More.", 2, 3),
        node("DRAM technology", "Dense.", 3, 3), node("Elaboration", "Even more.", 3, 3), node("ADDI X9, X10, #4 // add", "code", 3, 3)]),
        node("5.3 Caches", "Near.", 4, 2, [node("Summary", "In short.", 4, 3)])]}
    out = tidy(ir, "book.pdf")
    assert shape(out["sections"]) == [("5.2 Memory technologies", ["SRAM technology", "DRAM technology"]), ("5.3 Caches", ["Summary"])]
    text = section_text(out, out["sections"][0]["id"])
    assert all(t in text for t in ["A pyramid.", "More.", "Even more.", "code"])


def test_a_name_printed_on_every_page_is_removed():
    ir = {"sections": [node(f"{i}.1 Topic {i}", f"Text {i}.\n\nSome Student Name\n\nMore {i}.", i) for i in range(1, 9)]}
    out = tidy(ir, "book.pdf")
    assert "Some Student Name" not in str(out) and "More 8." in str(out)


def test_an_old_outline_is_brought_up_to_date_once(tmp_path):
    out = repair_sections({"ir": deck(), "path": str(tmp_path / "gone.pdf")})
    assert out["outline_version"] == VERSION and len(out["sections"]) == 2
    assert repair_sections({"ir": out, "path": "gone.pdf"})["sections"][0]["title"] == "Overview"
