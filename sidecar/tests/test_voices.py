"""Who speaks, how takes are judged, and where pauses land (no models)."""

import hashlib
import http.server
import threading
from collections import namedtuple

import numpy as np
import pytest

from tangent_sidecar import voices

Word = namedtuple("Word", "text start end")
RATE = voices.SAMPLE_RATE


@pytest.fixture(autouse=True)
def computer(monkeypatch, tmp_path):
    monkeypatch.setenv("HF_HOME", str(tmp_path))
    monkeypatch.setenv("TORCH_HOME", str(tmp_path / "torch"))
    monkeypatch.delenv("TANGENT_NARRATOR", raising=False)
    monkeypatch.setattr(voices, "apple_silicon", lambda: True)
    monkeypatch.setattr(voices, "memory", lambda: 16 * 1024 ** 3)
    monkeypatch.setattr(voices, "_current", None)
    voices._say.cache_clear()


def test_choice_of_narrator(monkeypatch):
    assert voices.choose()[0] == "caramel"
    voices.remember(0.5)
    assert voices.choose()[0] == "caramel"
    voices.remember(1.4)
    assert voices.choose()[0] == "neutts" and "1.40" in voices.choose()[1]
    monkeypatch.setenv("TANGENT_NARRATOR", "caramel")
    assert voices.choose()[0] == "caramel"
    monkeypatch.delenv("TANGENT_NARRATOR")
    voices.remember(0.5)
    monkeypatch.setattr(voices, "memory", lambda: 8 * 1024 ** 3)
    assert voices.choose()[0] == "neutts"
    monkeypatch.setattr(voices, "memory", lambda: 64 * 1024 ** 3)
    monkeypatch.setattr(voices, "apple_silicon", lambda: False)
    assert voices.choose()[0] == "neutts"


def test_no_usage_reports():
    import os
    assert os.environ["NEUTTS_TELEMETRY"] == "0" and os.environ["DO_NOT_TRACK"] == "1"


def judged(text, scores, heard):
    return voices.judge(voices.tokens(text), scores, heard)[0]


def test_a_take_is_judged_loosely():
    assert judged("The vaccine fits.", [.9, .56, .9], "thevaxinfits") == []  # spelled as heard
    assert judged("Then x squared grows.", [.9, .1, .9, .9], "thenexsquaredgrose") == []  # a letter's name
    assert judged("About four point five.", [.9, .02, .03, .01], "about") == []  # the aligner is deaf to numbers
    assert judged("When a helper agrees.", [.9, .02, .9, .9], "whenhelperagrees") == ["missed 'a'"]
    assert judged("A scout cell.", [.9, .9, .9], "ayathescoutcell") == ["5 extra letters"]


def caramel(monkeypatch, takes):
    """Caramel whose takes are judged as scripted: (problems, badness) per seed."""
    speaker = voices.Caramel.__new__(voices.Caramel)
    speaker.known, said = 0.5, []

    class Engine:
        def speak(self, text, seed=0, tone="", voice=""):
            said.append((text, seed, tone))
            return np.full(RATE, len(said) / 100, dtype=np.float32)

    speaker.engine = Engine()
    left = iter(takes)
    monkeypatch.setattr(voices, "check", lambda audio, text: ([{"word": "Hi", "start": .1, "end": .6}], *next(left)))
    return speaker, said


def test_only_failing_lines_are_said_again_and_the_best_take_wins(monkeypatch):
    speaker, said = caramel(monkeypatch, [([], 0)])
    speaker.say("Hi.", "calm", [])
    assert [seed for _, seed, _ in said] == [697]
    speaker, said = caramel(monkeypatch, [(["a"], .4), (["a"], .1), (["a", "b"], .9), (["a"], .3)])
    clip, _ = speaker.say("Hi.", "serious", [])
    assert len({seed for _, seed, _ in said}) == 4 and "restrained" in said[0][2]
    assert clip.max() == pytest.approx(.02)


def test_too_slow_a_mac_changes_narrator_for_good(monkeypatch):
    class Slow:
        def say(self, *_):
            voices.remember(2)
            raise voices.TooSlow

    class Quick:
        def say(self, *_):
            return "quick"

    monkeypatch.setattr(voices, "_current", Slow())
    monkeypatch.setattr(voices, "Neutts", Quick)
    assert voices.say("Hi.", "calm", []) == "quick"
    assert voices.choose()[0] == "neutts"


def test_pause_marks_become_what_each_narrator_understands():
    assert voices.Caramel.text(None, "Look, it moves.", [0]) == "Look, <p:200> it moves."
    assert voices.Caramel.text(None, "Tangent lines: a tangent.", []) == "Tanjent lines: a tangent."
    assert voices.Neutts.text(None, "Look, it moves.", [0]) == "Look. It moves."
    assert voices.Neutts.text(None, "Now it moves.", [0]) == "Now, it moves."


def test_trim_cuts_sounds_before_the_first_word_and_keeps_times_in_step():
    audio = np.ones(3 * RATE, dtype=np.float32)
    clip, times = voices.trim(audio, [{"word": "Hi", "start": 1.0, "end": 1.4}, {"word": "you", "start": 1.5, "end": 1.9}])
    assert len(clip) / RATE == pytest.approx(1.28)
    assert times[0]["start"] == pytest.approx(.08) and times[1]["end"] == pytest.approx(.98)


def test_a_marked_pause_lengthens_the_gap_and_moves_the_words_after_it():
    audio = np.concatenate([np.full(RATE, .1), np.zeros(RATE // 10), np.full(RATE, .1)]).astype(np.float32)
    times = [{"word": "Look,", "start": 0, "end": 1}, {"word": "there.", "start": 1.1, "end": 2.1}]
    longer, moved = voices.hold(audio, times, "Look, there.", [0])
    assert len(longer) / RATE == pytest.approx(2.4, abs=.02)
    assert moved[0]["end"] <= 1.06 and moved[1]["start"] == pytest.approx(1.4, abs=.02)
    # Words run together stay together.
    same, _ = voices.hold(np.full(2 * RATE, .1, dtype=np.float32), times, "Look, there.", [0])
    assert len(same) == 2 * RATE


def test_word_times_from_the_narrator_hang_on_the_script():
    spoken = [Word("So", 0, .2), Word("twenty", .2, .5), Word("germs", .5, .9)]
    assert [(t["word"], t["start"]) for t in voices.match_words("So, twenty germs.", spoken)] == [("So,", 0), ("twenty", .2), ("germs.", .5)]
    assert [t["word"] for t in voices.match_words("So, many germs.", spoken)] == ["So,", "germs."]
    assert voices.match_words("Different.", spoken) == [{"word": "Different.", "start": 0, "end": .9}]


def test_downloads_resume_and_damaged_ones_never_count(tmp_path):
    data = bytes(range(256)) * 4000
    ranges = []

    class Server(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            start = int(self.headers["Range"][6:-1])
            ranges.append(start)
            self.send_response(206)
            self.end_headers()
            self.wfile.write(data[start:])

        def log_message(self, *_):
            pass

    server = http.server.HTTPServer(("127.0.0.1", 0), Server)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url, target = f"http://127.0.0.1:{server.server_port}/model", tmp_path / "model"
    good = hashlib.sha256(data).hexdigest()
    try:
        (tmp_path / "model.part").write_bytes(data[:1000])
        seen = []
        voices.fetch(url, target, len(data), good, lambda done, total: seen.append((done, total)))
        assert target.read_bytes() == data and ranges == [1000] and seen[-1] == (len(data), len(data))
        voices.fetch(url, target, len(data), good)
        assert ranges == [1000]  # already there
        with pytest.raises(RuntimeError, match="damaged"):
            voices.fetch(url, tmp_path / "other", len(data), "0" * 64)
        assert not (tmp_path / "other").exists() and not (tmp_path / "other.part").exists()
    finally:
        server.shutdown()
