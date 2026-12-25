"""The voices in Settings: which one speaks, what each takes on disk, downloading and deleting them."""

import shutil
import time
from pathlib import Path

from . import voices

OLD = "models--kyutai--pocket-tts*"  # the narrator before 0.3


def _files(name):
    """[(file, size)] of everything a voice needs."""
    if name == "neutts":
        return []
    folder, aligner = voices.home() / "caramel-2", voices.ASSETS["aligner"]
    return [(folder / f, size) for f, (size, _) in voices.ASSETS["caramel"]["files"].items()] + [(voices.aligner_file(), aligner["size"])]


def _neutts():
    return sorted(voices.home().glob("neutts-mini-1*"))


def _weigh(path):
    if path.is_dir():
        return sum(f.stat().st_size for f in path.rglob("*") if f.is_file() and not f.is_symlink())
    return path.stat().st_size if path.is_file() else 0


def _ready(name):
    if name == "neutts":
        return any((p / "LICENSE").is_file() for p in _neutts())
    return all(f.is_file() and f.stat().st_size == size for f, size in _files(name))


def _on_disk(name):
    """Files of this voice, half-downloaded ones too. The aligner's name is a common one, so only its exact size counts."""
    if name == "neutts":
        return _neutts()
    aligner, size = voices.aligner_file(), voices.ASSETS["aligner"]["size"]
    found = [voices.home() / "caramel-2"]
    if aligner.is_file() and aligner.stat().st_size == size:
        found.append(aligner)
    return [p for p in found if p.exists()]


def _old():
    """Files of the narrator of older versions, with the shared pieces nothing else links to."""
    hub = voices.home().parent / "hub"
    folders = list(hub.glob(OLD))
    linked = lambda folder: {p.resolve() for p in folder.rglob("*") if p.is_symlink() and p.resolve().is_file()}  # noqa: E731
    ours = set().union(*(linked(f) for f in folders))
    blobs = (hub / "blobs").resolve()
    others = set().union(*(linked(f) for f in hub.glob("models--*") if f not in folders)) if ours else set()
    return folders + sorted(p for p in ours - others if blobs in p.parents)


def _size(name):
    return voices.ASSETS["neutts"]["size"] if name == "neutts" else sum(size for _, size in _files(name))


def voice_status(params, progress=None):
    fits = voices.apple_silicon() and voices.memory() >= voices.MIN_MEMORY
    return {
        "using": voices.choose()[0],
        "best": voices.recommend()[0],
        "voices": [{"name": name, "fits": name == "neutts" or fits, "ready": _ready(name), "size": _size(name),
                    "disk": sum(map(_weigh, _on_disk(name))), "speaker": voices.speaker(name)} for name in voices.NARRATORS],
        "old": sum(map(_weigh, _old())),
    }


def _known(params):
    name = params.get("name")
    if name not in voices.NARRATORS:
        raise ValueError(f"unknown voice: {name}")
    return name


def voice_use(params, progress=None):
    name = _known(params)
    if not _ready(name):
        raise ValueError("Download this voice first.")
    voices.pick(name)
    return voice_status({})


def voice_speaker(params, progress=None):
    """Who speaks in a voice, whether or not it is the one in use."""
    name, who = _known(params), params.get("speaker")
    if who not in voices.SPEAKERS[name]:
        raise ValueError(f"unknown speaker: {who}")
    voices.pick(None, (name, who))
    return voice_status({})


def voice_download(params, progress=None):
    """Downloads, then speaks with it from the next line on. Stopped downloads carry on where they were."""
    name = _known(params)
    missing = _size(name) - sum(map(_weigh, _on_disk(name)))
    voices.home().mkdir(parents=True, exist_ok=True)
    if not _ready(name) and shutil.disk_usage(voices.home()).free < missing * (2 if name == "neutts" else 1) + 5e8:
        raise ValueError(f"There is not enough free space. This voice needs {missing / 1e9:.1f} GB.")
    last = 0.0

    def report(before):
        def tell(done, _):
            nonlocal last
            if progress and time.monotonic() - last > 0.25:
                last = time.monotonic()
                progress({"done": before + done, "total": _size(name)})
        return tell
    if name == "neutts":
        voices.neutts_files(report(0))
    else:
        voices.caramel_weights(report(0))
        voices.aligner_weights(report(_size(name) - voices.ASSETS["aligner"]["size"]))
    voices.pick(name)
    return voice_status({})


def voice_delete(params, progress=None):
    if params.get("name") == "old":
        gone = _old()
    else:
        name = _known(params)
        if voices.choose()[0] == name:
            raise ValueError("This voice is in use. Pick the other one first.")
        gone = _on_disk(name)
    for path in gone:
        path = Path(path)
        shutil.rmtree(path) if path.is_dir() and not path.is_symlink() else path.unlink(missing_ok=True)
    return voice_status({})
