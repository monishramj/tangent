"""Voices in Settings: picking, downloading (faked) and deleting only what belongs to them."""

import json

import pytest

from tangent_sidecar import voice_files, voices


@pytest.fixture(autouse=True)
def computer(monkeypatch, tmp_path):
    monkeypatch.setenv("HF_HOME", str(tmp_path / "models"))
    monkeypatch.setenv("TORCH_HOME", str(tmp_path / "torch"))
    monkeypatch.delenv("TANGENT_NARRATOR", raising=False)
    monkeypatch.setattr(voices, "apple_silicon", lambda: True)
    monkeypatch.setattr(voices, "memory", lambda: 16 * 1024 ** 3)
    monkeypatch.setattr(voices, "_current", None)
    monkeypatch.setattr(voices, "ASSETS", {
        "caramel": {"url": "", "files": {"model": [100, ""], "vocoder": [20, ""]}},
        "aligner": {"url": "", "size": 30, "sha256": ""},
        "neutts": {"url": "", "size": 10, "sha256": "12345678"}})

    def fetch(url, target, size, sha256, progress):
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(b"x" * size)
        progress(size, size)
        return target
    monkeypatch.setattr(voices, "fetch", fetch)


def neutts():
    folder = voices.home() / "neutts-mini-1-12345678"
    folder.mkdir(parents=True)
    (folder / "LICENSE").write_text("ok")


def of(status, name):
    return next(v for v in status["voices"] if v["name"] == name)


def test_a_download_reports_and_is_used_from_then_on():
    seen = []
    status = voice_files.voice_download({"name": "caramel"}, seen.append)
    assert seen[0] == {"done": 100, "total": 150}
    assert status["using"] == "caramel" and of(status, "caramel") == {"name": "caramel", "fits": True, "ready": True, "size": 150, "disk": 150, "speaker": "woman"}
    assert not of(status, "neutts")["ready"]


def test_the_pick_beats_the_computers_own_choice_and_needs_files():
    with pytest.raises(ValueError, match="Download"):
        voice_files.voice_use({"name": "neutts"})
    neutts()
    status = voice_files.voice_use({"name": "neutts"})
    assert (status["using"], status["best"]) == ("neutts", "caramel")
    (voices.home() / "choice.json").write_text(json.dumps({"narrator": "../x"}))
    assert voices.choose()[0] == "caramel"


def test_a_pick_this_computer_cannot_run_is_ignored(monkeypatch):
    voices.pick("caramel")
    monkeypatch.setattr(voices, "apple_silicon", lambda: False)
    assert voices.choose()[0] == "neutts"


def test_a_new_pick_replaces_the_loaded_voice(monkeypatch):
    class Speaker:
        def __init__(self, name): self.name = name
        def say(self, text, mood, pauses): return self.name
    monkeypatch.setattr(voices, "Caramel", lambda: Speaker("caramel"))
    monkeypatch.setattr(voices, "Neutts", lambda: Speaker("neutts"))
    monkeypatch.setattr(voices, "_aligner", type("A", (), {"__call__": lambda s: None, "cache_clear": lambda s: None})())
    voices._say.cache_clear()
    assert voices.say("Hi.", "calm", []) == "caramel"
    voices.pick("neutts")
    assert voices.say("Hi.", "calm", []) == "neutts"
    voices.release()


def test_each_voice_keeps_its_own_speaker():
    assert of(voice_files.voice_speaker({"name": "neutts", "speaker": "oscar"}), "neutts")["speaker"] == "oscar"
    assert voices.picked() is None  # setting a speaker picks no voice
    voices.pick("caramel")
    status = voice_files.voice_speaker({"name": "caramel", "speaker": "man"})
    assert (of(status, "caramel")["speaker"], of(status, "neutts")["speaker"], voices.picked()) == ("man", "oscar", "caramel")
    with pytest.raises(ValueError, match="unknown speaker"):
        voice_files.voice_speaker({"name": "caramel", "speaker": "oscar"})
    (voices.home() / "choice.json").write_text('{"narrator": "neutts", "speakers": {"neutts": null}}')
    assert voices.speaker("neutts") == "caramel"


def test_another_speaker_says_kept_lines_anew(monkeypatch):
    class Speaker:
        def say(self, text, mood, pauses): return voices.speaker("caramel")
    monkeypatch.setattr(voices, "Caramel", Speaker)
    monkeypatch.setattr(voices, "_aligner", type("A", (), {"__call__": lambda s: None, "cache_clear": lambda s: None})())
    voices._say.cache_clear()
    assert voices.say("Hi.", "calm", []) == "woman"
    loaded = voices._current
    voices.pick(None, ("caramel", "man"))
    assert voices.say("Hi.", "calm", []) == "man" and voices._current is loaded
    voices.release()


def test_deleting_keeps_the_voice_in_use_and_files_of_others():
    voice_files.voice_download({"name": "caramel"})
    with pytest.raises(ValueError, match="in use"):
        voice_files.voice_delete({"name": "caramel"})
    neutts()
    voice_files.voice_use({"name": "neutts"})
    voices.aligner_file().write_bytes(b"someone else's model.pt")
    status = voice_files.voice_delete({"name": "caramel"})
    assert of(status, "caramel")["disk"] == 0 and of(status, "neutts")["ready"]
    assert voices.aligner_file().exists()  # another size: not ours
    with pytest.raises(ValueError, match="unknown"):
        voice_files.voice_delete({"name": "../.."})


def test_old_voice_files_go_without_the_pieces_others_share():
    hub = voices.home().parent / "hub"
    (hub / "blobs").mkdir(parents=True)
    for name in ("mine", "shared"):
        (hub / "blobs" / name).write_bytes(b"x" * 50)
    old, other = hub / "models--kyutai--pocket-tts-without-voice-cloning", hub / "models--docling--x"
    for folder, names in ((old, ("mine", "shared")), (other, ("shared",))):
        folder.mkdir()
        for name in names:
            (folder / name).symlink_to(hub / "blobs" / name)
    assert voice_files.voice_status({})["old"] == 50
    assert voice_files.voice_delete({"name": "old"})["old"] == 0
    assert not old.exists() and not (hub / "blobs" / "mine").exists()
    assert (hub / "blobs" / "shared").exists() and (other / "shared").exists()


def test_the_aligner_is_where_torch_looks():
    import torch
    assert voices.aligner_file().parent.parent == __import__("pathlib").Path(torch.hub.get_dir())
