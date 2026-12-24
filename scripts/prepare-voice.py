#!/usr/bin/env python3
"""Pack NeuTTS Mini 1 for a Tangent release (Windows, Linux, and Macs that are too small for Caramel).

    python3 scripts/prepare-voice.py MODEL_FOLDER MOODS_FOLDER TAG

MODEL_FOLDER holds the two .gguf files from https://huggingface.co/neuphonic/neutts-mini-1 (accept its terms there
first); MOODS_FOLDER holds moods.json (mood -> what its recording says) and one .mtv per mood. Writes
release-assets/neutts-mini-1.zip and its size and checksum into sidecar/tangent_sidecar/voice-assets.json.
Uploads nothing: attach the zip to the GitHub release TAG yourself. The same input always gives the same zip."""
import hashlib
import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODEL = ("neutts-backbone-q8_0.gguf", "neutts-decoder-q8_0.gguf")
MOODS = ("calm", "curious", "confident", "amused", "serious")
NOTICE = """NeuTTS Mini 1, (c) Neuphonic Limited, https://huggingface.co/neuphonic/neutts-mini-1
Unmodified model files, redistributed under the NeuTTS Open License 1.1 (see LICENSE): free to use, except for
commercial use by organisations with a yearly revenue of US$1 million or more, which need a licence from Neuphonic.

The .mtv voices were made for Tangent from speech generated with Caramel-2's built-in female voice.
Caramel-2, Copyright 2026 Cloudy Softwares Inc. (https://cloudy.so), Apache License 2.0.
"""


def main(model, moods, tag):
    texts = json.loads((moods / "moods.json").read_text())
    if set(texts) != set(MOODS):
        raise SystemExit(f"moods.json must describe exactly {', '.join(MOODS)}")
    files = {name: (model / name).read_bytes() for name in MODEL}
    files |= {f"{mood}.mtv": (moods / f"{mood}.mtv").read_bytes() for mood in MOODS}
    files["moods.json"] = json.dumps(texts, indent=1).encode()
    files["NOTICE"] = NOTICE.encode()
    files["LICENSE"] = (ROOT / "sidecar/tangent_sidecar/licenses/neutts/LICENSE").read_bytes()
    target = ROOT / "release-assets/neutts-mini-1.zip"
    target.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(target, "w") as archive:  # the models do not compress
        for name, data in files.items():
            archive.writestr(zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0)), data)
    data = target.read_bytes()
    assets = ROOT / "sidecar/tangent_sidecar/voice-assets.json"
    text = assets.read_text()
    entry = {"url": f"https://github.com/monishramj/tangent/releases/download/{tag}/{target.name}",
             "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}
    head = text[:text.index('  "neutts":')]
    body = json.dumps(entry, indent=2).replace("\n", "\n  ")
    assets.write_text(head + '  "neutts": ' + body + "\n}\n")
    print(f"{target} ({len(data) / 1e6:.0f} MB): attach it to release {tag}")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    main(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3])
