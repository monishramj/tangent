import json
import sys
import time
import wave

import pytest

from tangent_sidecar import handle, main


@pytest.fixture
def models(monkeypatch):
    """A narrator that says every line in one second, half a second per word."""
    import numpy as np
    from tangent_sidecar import tts, voices

    calls = {"loads": 0, "lines": []}

    class Narrator:
        def __init__(self):
            calls["loads"] += 1

        def say(self, text, mood, pauses):
            print("model diagnostic")
            calls["lines"].append((text, mood, pauses))
            times = [{"word": w, "start": .02 + .24 * k, "end": .2 + .24 * k} for k, (w, _) in enumerate(voices.tokens(text))]
            return np.zeros(48000, dtype=np.float32), times

    monkeypatch.setattr(voices, "choose", lambda: ("neutts", "test"))
    monkeypatch.setattr(voices, "Neutts", Narrator)
    monkeypatch.setattr(voices, "_current", None)
    voices._say.cache_clear()
    yield calls
    if tts._idle:
        tts._idle.cancel()


def test_rpc_wav_word_times_and_warm_models(models, tmp_path):
    assert handle({"id": 0, "method": "tts_warm", "params": {}}) == {"id": 0, "result": "ready"}
    for i in range(3):
        path = tmp_path / f"{i}.wav"
        result = handle({"id": i, "method": "tts_align", "params": {"text": "Hello, !!! world!", "out_path": str(path)}})
        assert result == {"id": i, "result": {
            "wav_path": str(path), "sec": 1.0,
            "words": [{"word": "Hello,", "start": 0.02, "end": 0.2}, {"word": "world!", "start": 0.26, "end": 0.44}],
            "segments": [{"start": 0.0, "end": 1.0}],
        }}
        with wave.open(str(path)) as wav:
            assert (wav.getframerate(), wav.getnframes(), wav.getnchannels()) == (48000, 48000, 1)
    assert models["loads"] == 1
    assert models["lines"] == [("Hello, !!! world!", "calm", ())]  # the same line is not said twice


def test_moods_and_pauses_reach_the_narrator_and_a_quiet_spell_frees_it(models, tmp_path):
    from tangent_sidecar import tts, voices
    result = handle({"id": 1, "method": "tts_align", "params": {
        "segments": ["Wait, look closer.", "It fell."], "moods": ["curious", "amused"], "pauses": [[0], []],
        "out_path": str(tmp_path / "x.wav")}})
    assert "error" not in result
    assert models["lines"] == [("Wait, look closer.", "curious", (0,)), ("It fell.", "amused", ())]
    tts._speaking.acquire()
    tts._unload()  # never in the middle of a scene
    assert voices._current is not None
    tts._speaking.release()
    tts._unload()
    assert voices._current is None


def test_segments_get_gaps_and_offset_alignment(models, tmp_path):
    path = tmp_path / "beats.wav"
    result = handle({"id": 1, "method": "tts_align", "params": {
        "segments": ["Hello world.", "Again, 42 times."], "out_path": str(path), "gap_sec": 0.5}})["result"]
    # Each fake segment is 1 s of audio; 0.5 s of silence between them, none after the last.
    assert result["sec"] == 2.5
    assert result["segments"] == [{"start": 0.0, "end": 1.0}, {"start": 1.5, "end": 2.5}]
    assert [w["word"] for w in result["words"]] == ["Hello", "world.", "Again,", "times."]
    assert [w["start"] for w in result["words"]] == [0.02, 0.26, 1.52, 1.76]
    with wave.open(str(path)) as wav:
        assert wav.getnframes() == 120000


def test_default_gap(models, tmp_path):
    result = handle({"id": 1, "method": "tts_align", "params": {
        "segments": ["Hello world.", "Hello world."], "out_path": str(tmp_path / "x.wav")}})["result"]
    assert result["segments"][1]["start"] == 1.45


@pytest.mark.parametrize("params", [
    {}, {"text": "", "out_path": "x.wav"},
    {"text": 42, "out_path": "x.wav"}, {"text": "123 !!!", "out_path": "x.wav"},
    {"text": "hello", "out_path": ""}, {"text": "hello", "out_path": 42},
    {"text": "hello <p:900> there", "out_path": "x.wav"}, {"text": "(whisper) hello", "out_path": "x.wav"}, None,
    {"segments": ["hello"], "out_path": "x.wav", "moods": ["angry"]}, {"segments": ["hello"], "out_path": "x.wav", "moods": []},
    {"segments": ["hello there"], "out_path": "x.wav", "pauses": [[1]]}, {"segments": ["hello there"], "out_path": "x.wav", "pauses": [[-1]]},
    {"segments": ["hello there"], "out_path": "x.wav", "pauses": [["0"]]}, {"segments": ["hello there"], "out_path": "x.wav", "pauses": []},
    {"segments": [], "out_path": "x.wav"}, {"segments": "hello", "out_path": "x.wav"},
    {"segments": ["hello", ""], "out_path": "x.wav"}, {"segments": ["hello", "123"], "out_path": "x.wav"},
    {"segments": ["hello"], "out_path": "x.wav", "gap_sec": -1},
    {"segments": ["hello"], "out_path": "x.wav", "gap_sec": "0.4"},
    {"segments": ["hello"], "out_path": "x.wav", "gap_sec": True},
    {"segments": ["hello"], "out_path": "x.wav", "gap_sec": 99},
])
def test_invalid_params_do_not_load_models(monkeypatch, params):
    from tangent_sidecar import voices
    monkeypatch.setattr(voices, "narrator", lambda: pytest.fail("loaded models for invalid params"))
    result = handle({"id": 8, "method": "tts_align", "params": params})
    assert result["id"] == 8 and "error" in result


def test_json_lines_keeps_stdout_clean_and_recovers(models, tmp_path, monkeypatch, capsys):
    requests = [
        {"id": 1, "method": "tts_align", "params": {"text": "Hello world", "out_path": str(tmp_path / "missing" / "x.wav")}},
        {"id": 2, "method": "tts_align", "params": {"text": "Hello world", "out_path": str(tmp_path / "ok.wav")}},
        {"id": 3, "method": "ping", "params": {}},
    ]
    import io
    monkeypatch.setattr(sys, "stdin", io.StringIO("".join(json.dumps(r) + "\n" for r in requests)))
    main()
    captured = capsys.readouterr()
    lines = [json.loads(line) for line in captured.out.splitlines()]
    replies = [line for line in lines if "progress" not in line]
    assert {"id": 2, "progress": {"lines": 1}} in lines
    assert "error" in replies[0]
    assert replies[1]["result"]["sec"] == 1
    assert replies[2] == {"id": 3, "result": "pong"}
    assert "model diagnostic" in captured.err


@pytest.mark.slow
def test_real_tts_align(tmp_path):
    text = "A scout cell swallows that piece, carries it to a lymph node, and holds bits of it up for inspection."
    started = time.perf_counter()
    reply = handle({"id": 1, "method": "tts_align", "params": {
        "text": text, "out_path": str(tmp_path / "real.wav"),
    }})
    elapsed = time.perf_counter() - started
    assert "error" not in reply, reply
    result = reply["result"]
    words = result["words"]
    assert [w["word"] for w in words] == text.split()
    assert all(0 <= w["start"] < w["end"] <= result["sec"] for w in words)
    assert all(a["end"] <= b["start"] for a, b in zip(words, words[1:]))
    print(json.dumps({"audio_sec": result["sec"], "elapsed_sec": elapsed,
                      "rtf_compute_over_audio": elapsed / result["sec"],
                      "realtime_speed": result["sec"] / elapsed,
                      "words": words, "monotonic": True, "positive_durations": True}))


def test_list_gaps_are_in_the_wav_but_outside_speech_spans(models, tmp_path):
    path = tmp_path / "pauses.wav"
    result = handle({"id": 1, "method": "tts_align", "params": {
        "segments": ["One.", "Two.", "Three."], "out_path": str(path),
        "gap_sec": [0.5, 0, 3],
    }})["result"]
    assert result["sec"] == 6.5
    assert result["segments"] == [
        {"start": 0, "end": 1}, {"start": 1.5, "end": 2.5}, {"start": 2.5, "end": 3.5},
    ]
    assert [word["start"] for word in result["words"]] == [0.02, 1.52, 2.52]
    with wave.open(str(path)) as wav:
        assert wav.getnframes() == 312000
        wav.setpos(168000)
        assert wav.readframes(144000) == bytes(144000 * wav.getsampwidth())


@pytest.mark.parametrize("gap", [[], [0, 0], [True], [-1], [6], ["0.5"], [float("nan")], [float("inf")]])
def test_invalid_gap_lists_are_rejected_before_loading_models(monkeypatch, gap):
    test_invalid_params_do_not_load_models(monkeypatch, {"text": "Hello", "out_path": "x.wav", "gap_sec": gap})
