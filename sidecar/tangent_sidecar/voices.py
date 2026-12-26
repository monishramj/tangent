"""The narrators, their downloads, and the one place that picks which of them speaks.

Caramel-2 (female) speaks on Apple Silicon Macs that are quick and roomy enough; NeuTTS Mini 1, in moods recorded
from Caramel, speaks everywhere else. Settings can pick one of them instead, and who speaks in it (`pick`, voice_files.py).

`python -m tangent_sidecar.voices` downloads what this computer needs, printing `label done total` in bytes; the
app's setup shows that. Stopped downloads carry on where they were.
"""

import atexit
import gc
import hashlib
import json
import os
import platform
import re
import sys
import time
import zipfile
from functools import lru_cache
from pathlib import Path

# Before neutts is imported anywhere: no usage reports, ever.
os.environ["NEUTTS_TELEMETRY"] = "0"
os.environ["DO_NOT_TRACK"] = "1"
os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")

SAMPLE_RATE = 48000
NARRATORS = ("caramel", "neutts")
# Who can speak in each, the first unless picked. Mirrors src/voices.ts. NeuTTS brings its own voices; they know no moods.
SPEAKERS = {"caramel": {"woman": "caramel-2-female", "man": "caramel-2-male"}, "neutts": {"caramel": None, "amelia": "amelia", "oscar": "oscar"}}
MOODS = ("calm", "curious", "confident", "amused", "serious")
SLOW = 1.0  # seconds of work per second of speech; above it a film would stall
MIN_MEMORY = 12 * 1024 ** 3  # Caramel and the aligner take about 5 GB at their peak

# Pinned addresses, sizes and checksums. NeuTTS comes from Tangent's own release: scripts/prepare-voice.py.
ASSETS = json.loads((Path(__file__).parent / "voice-assets.json").read_text())


def log(message):
    print(f"voice: {message}", file=sys.stderr, flush=True)


# ---- Choosing ---------------------------------------------------------------------------------

def apple_silicon():
    return sys.platform == "darwin" and platform.machine() == "arm64"


def memory():
    try:
        return os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")
    except (ValueError, OSError, AttributeError):
        return 0


def home():
    """Beside the other models: <app data>/runtime/models in the app, the Hugging Face cache in development."""
    return Path(os.environ.get("HF_HOME") or Path.home() / ".cache" / "huggingface") / "tangent-voices"


def measured():
    """Caramel's speed on this computer, measured once; None before that."""
    try:
        return float(json.loads((home() / "speed.json").read_text())["caramel"])
    except (OSError, ValueError, KeyError, TypeError):
        return None


def remember(speed):
    home().mkdir(parents=True, exist_ok=True)
    (home() / "speed.json").write_text(json.dumps({"caramel": round(speed, 3)}))


def _choice():
    try:
        saved = json.loads((home() / "choice.json").read_text())
        return saved if isinstance(saved, dict) else {}
    except (OSError, ValueError):
        return {}


def picked():
    """The voice picked in Settings, or None: then the computer decides."""
    name = _choice().get("narrator")
    return name if name in NARRATORS else None


def speaker(name):
    """Who speaks in this voice."""
    saved = _choice().get("speakers")
    who = saved.get(name) if isinstance(saved, dict) else None
    return who if who in SPEAKERS[name] else next(iter(SPEAKERS[name]))


def pick(name=None, who=None):
    """Speak with the voice `name`; `who` sets its speaker, also of a voice that is not in use."""
    saved = _choice()
    kept = {n: speaker(n) for n in NARRATORS}
    if who:
        kept[who[0]] = who[1]
    home().mkdir(parents=True, exist_ok=True)
    (home() / "choice.json").write_text(json.dumps({"narrator": name or saved.get("narrator"), "speakers": kept}))


def choose():
    """(narrator, reason)"""
    forced = os.environ.get("TANGENT_NARRATOR")
    if forced in NARRATORS:
        return forced, "set by TANGENT_NARRATOR"
    name = picked()
    if name == "neutts" or (name and apple_silicon()):
        return name, "picked in Settings"
    return recommend()


def recommend():
    """(narrator, reason): the best one this computer can keep up with."""
    if not apple_silicon():
        return "neutts", "Caramel needs an Apple Silicon Mac"
    if memory() < MIN_MEMORY:
        return "neutts", "not enough memory for Caramel"
    speed = measured()
    if speed is not None and speed > SLOW:
        return "neutts", f"Caramel is too slow here ({speed:.2f} s of work per second of speech)"
    return "caramel", "Apple Silicon"


# ---- Downloads --------------------------------------------------------------------------------

on_download = lambda: None  # noqa: E731  called for every piece that arrives


def fetch(url, target, size, sha256, progress=lambda done, total: None):
    """Download to `target`, carrying on from an earlier attempt. The checksum decides, so a damaged file never counts."""
    import ssl
    import urllib.error
    import urllib.request

    import certifi

    if target.is_file() and target.stat().st_size == size:
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    part = target.with_name(target.name + ".part")
    have = part.stat().st_size if part.exists() else 0
    if have > size:
        part.unlink()
        have = 0
    if have < size:
        request = urllib.request.Request(url, headers={"Range": f"bytes={have}-", "User-Agent": "tangent"})
        try:
            with urllib.request.urlopen(request, timeout=60, context=ssl.create_default_context(cafile=certifi.where())) as response:
                if response.status != 206:  # the server ignored the range
                    have = 0
                with part.open("ab" if have else "wb") as out:
                    while chunk := response.read(1 << 20):
                        out.write(chunk)
                        have += len(chunk)
                        progress(have, size)
                        on_download()
        except urllib.error.HTTPError as error:
            raise RuntimeError(f"Could not download {url} ({error.code})") from error
    digest = hashlib.sha256()
    with part.open("rb") as done:
        while chunk := done.read(1 << 22):
            digest.update(chunk)
    if digest.hexdigest() != sha256:
        if have >= size:
            part.unlink()
        raise RuntimeError(f"The download of {target.name} is incomplete or damaged; it will be tried again")
    part.replace(target)
    return target


def caramel_weights(progress=lambda done, total: None):
    url, files = ASSETS["caramel"]["url"], ASSETS["caramel"]["files"]
    folder, before = home() / "caramel-2", 0
    total = sum(size for size, _ in files.values())
    for name, (size, sha256) in files.items():
        fetch(url + name, folder / name, size, sha256, lambda done, _, before=before: progress(before + done, total))
        before += size
    return folder


def neutts_files(progress=lambda done, total: None):
    """The model's page asks for an account, so Tangent's own release carries the files (licence included)."""
    if local := os.environ.get("TANGENT_NEUTTS_DIR"):
        return Path(local)
    asset = ASSETS["neutts"]
    folder = home() / f"neutts-mini-1-{asset['sha256'][:8]}"
    if not (folder / "LICENSE").is_file():
        archive = fetch(asset["url"], home() / "neutts-mini-1.zip", asset["size"], asset["sha256"], progress)
        unpacked = folder.with_name(folder.name + ".new")
        with zipfile.ZipFile(archive) as z:
            z.extractall(unpacked)
        unpacked.replace(folder)
        archive.unlink()
    return folder


def aligner_file():
    """Where torch.hub looks for it (found without loading torch), so torchaudio finds it already there."""
    cache = os.environ.get("XDG_CACHE_HOME") or "~/.cache"
    return Path(os.environ.get("TORCH_HOME") or f"{cache}/torch").expanduser() / "hub" / "checkpoints" / "model.pt"


def aligner_weights(progress=lambda done, total: None):
    asset = ASSETS["aligner"]
    return fetch(asset["url"], aligner_file(), asset["size"], asset["sha256"], progress)


def download():
    last = 0.0

    def report(label):
        def progress(done, total):
            nonlocal last
            if done >= total or time.monotonic() - last > 0.5:
                last = time.monotonic()
                print(label, done, total, flush=True)
        return progress
    name, reason = choose()
    log(f"{name} ({reason})")
    if name == "neutts":
        neutts_files(report("voice"))
    else:
        caramel_weights(report("voice"))
        aligner_weights(report("timing"))


# ---- Checking a take --------------------------------------------------------------------------

def tokens(text):
    """(spoken word, letters the aligner knows) pairs; tokens without letters drop out."""
    pairs = [(w, re.sub(r"[^a-z']", "", w.lower())) for w in text.split()]
    return [(w, n) for w, n in pairs if n]


@lru_cache(maxsize=1)
def _aligner():
    import torchaudio

    aligner_weights()
    bundle = torchaudio.pipelines.MMS_FA
    return bundle.get_model(), bundle.get_tokenizer(), bundle.get_aligner(), bundle.sample_rate


def extra_letters(heard, wanted):
    """Longest run of heard letters that the text has no place for. Spelling differences ("peace" for "piece", "eks"
    for "x") only ever make runs of one or two."""
    rows, cols = len(heard) + 1, len(wanted) + 1
    cost = [[i + j if not i or not j else 0 for j in range(cols)] for i in range(rows)]
    for i in range(1, rows):
        for j in range(1, cols):
            cost[i][j] = min(cost[i - 1][j - 1] + (heard[i - 1] != wanted[j - 1]), cost[i - 1][j] + 1, cost[i][j - 1] + 1)
    i, j, run, longest = rows - 1, cols - 1, 0, 0
    while i or j:
        if i and cost[i][j] == cost[i - 1][j] + 1:
            i, run = i - 1, run + 1
            longest = max(longest, run)
            continue
        run = 0
        if i and j and cost[i][j] == cost[i - 1][j - 1] + (heard[i - 1] != wanted[j - 1]):
            i, j = i - 1, j - 1
        else:
            j -= 1
    return longest


MISSED = 0.35  # an aligned word below this was slurred or left out
# The aligner learned from text without numbers and stays silent on them, however clearly they are said.
NUMBERS = set("""zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen
seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion
point half percent""".split())


def judge(words, scores, heard):
    """(problems, how bad) for a take: words that are not there, and sounds nobody wrote. No problems is a good take.
    Single letters are read by name ("eks"), so only "a" and "I" are held to their score."""
    held = [(w, s) for (w, n), s in zip(words, scores, strict=True) if n not in NUMBERS and (len(n) > 1 or n in "ai")]
    extra = extra_letters(heard, "".join(n for _, n in words).replace("'", ""))
    problems = [f"missed {w!r}" for w, s in held if s < MISSED] + ([f"{extra} extra letters"] if extra >= 3 else [])
    return problems, sum(max(0, 0.6 - s) for _, s in held) + (extra / 10 if extra >= 3 else 0)


def check(audio, text, rate=SAMPLE_RATE):
    """(word times, problems, how bad) for one take. The aligner that times the words also tells how well they fit."""
    import torch
    import torchaudio

    model, tokenizer, aligner, align_rate = _aligner()
    words = tokens(text)
    wav = torchaudio.functional.resample(torch.from_numpy(audio)[None], rate, align_rate)
    with torch.inference_mode():
        emission, _ = model(wav)
    spans = aligner(emission[0], tokenizer([n for _, n in words]))
    second = wav.shape[1] / emission.shape[1] / align_rate
    times = [{"word": w, "start": s[0].start * second, "end": s[-1].end * second} for (w, _), s in zip(words, spans, strict=True)]
    scores = [sum(float(t.score) * (t.end - t.start) for t in s) / sum(t.end - t.start for t in s) for s in spans]
    labels = torchaudio.pipelines.MMS_FA.get_labels(star=None)
    best = torch.unique_consecutive(emission[0][:, :len(labels)].argmax(-1)).tolist()
    return times, *judge(words, scores, "".join(labels[i] for i in best if i).replace("'", ""))


def trim(audio, times, rate=SAMPLE_RATE, before=0.08, after=0.3):
    """Cut what comes before the first word and long after the last one: silence, clicks, added sounds."""
    import numpy as np

    start = max(0, round((times[0]["start"] - before) * rate))
    end = min(len(audio), round((times[-1]["end"] + after) * rate))
    clip = np.array(audio[start:end], dtype=np.float32)
    fade = min(round(0.01 * rate), len(clip) // 2)
    clip[:fade] *= np.linspace(0, 1, fade)
    clip[len(clip) - fade:] *= np.linspace(1, 0, fade)
    offset, length = start / rate, len(clip) / rate
    moved, at = [], 0.0
    for t in times:
        a = min(length, max(at, t["start"] - offset))
        at = min(length, max(a, t["end"] - offset))
        moved.append({"word": t["word"], "start": a, "end": at})
    return clip, moved


PAUSE = 0.4  # seconds of quiet a marked pause has at least
QUIET = 0.02  # RMS; speech sits near 0.1


def hold(audio, times, text, pauses, rate=SAMPLE_RATE):
    """Narrators take pause marks as hints. Where one passed over a mark but there is a gap between the two words,
    lengthen the gap. Words run together are left alone: a hole in the middle of a sound is worse than no pause."""
    import numpy as np

    words, step = text.split(), rate // 100
    for i in sorted(pauses, reverse=True):
        # Which timed words stand before and after the mark; tokens without letters have no time.
        before = len(tokens(" ".join(words[:i + 1]))) - 1
        if len(times) != len(tokens(text)) or not 0 <= before < len(times) - 1:
            continue
        a, b = times[before], times[before + 1]
        first = int(((a["start"] + a["end"]) / 2) * rate) // step
        last = int(((b["start"] + min(b["end"], b["start"] + 0.1)) / 2) * rate) // step
        loud = [float(np.sqrt(np.mean(audio[k * step:(k + 1) * step] ** 2))) for k in range(first, last)]
        if not loud or min(loud) > QUIET:
            continue
        low = high = loud.index(min(loud))
        while low > 0 and loud[low - 1] <= QUIET:
            low -= 1
        while high < len(loud) - 1 and loud[high + 1] <= QUIET:
            high += 1
        missing = PAUSE - (high - low + 1) / 100
        if missing <= 0:
            continue
        cut = (first + (low + high + 1) // 2) * step
        fade = np.linspace(1, 0, step // 2)
        left, right = audio[:cut].copy(), audio[cut:].copy()
        left[-len(fade):] *= fade[:len(left)]
        right[:len(fade)] *= fade[::-1][:len(right)]
        audio = np.concatenate([left, np.zeros(round(missing * rate), dtype=np.float32), right])
        added, at = round(missing * rate) / rate, cut / rate
        times = [{**t, "end": min(t["end"], at)} if k <= before else {**t, "start": max(t["start"], at) + added, "end": t["end"] + added}
                 for k, t in enumerate(times)]
    return audio, times


# ---- Narrators --------------------------------------------------------------------------------

class TooSlow(Exception):
    pass


class Caramel:
    TONES = {
        "calm": "",
        "curious": "thoughtful and warm, speaking clearly with little pauses",
        "confident": "speaking clearly and confidently at full voice, like presenting to a room",
        "amused": "warm, smiling, cheerful tone",
        "serious": "serious, lower pitched, slow and restrained",
    }
    SEEDS = (697, 7, 42, 1234)

    def __init__(self):
        from .caramel import CaramelEngine

        self.engine = CaramelEngine(caramel_weights())
        self.known = measured()

    def text(self, text, pauses):
        """Its own pause marks, which it breathes on rather than reads. With a capital, "Tangent" gets a hard g."""
        text = text.replace("Tangent", "Tanjent")
        return " ".join(w + (" <p:200>" if i in pauses else "") for i, w in enumerate(text.split()))

    def _speed(self, text):
        from .limits import thermal_state

        self.engine.speak("Hello there.")  # the first run compiles; it says nothing about speed
        speeds = []
        for _ in range(2):  # one slow run may be another app's fault
            start = time.monotonic()
            seconds = len(self.engine.speak(text)) / SAMPLE_RATE
            speeds.append((time.monotonic() - start) / seconds)
            if speeds[-1] <= SLOW:
                break
        self.known = min(speeds)
        log(f"Caramel needs {self.known:.2f} s per second of speech here")
        if self.known > SLOW and (thermal_state() or 0) >= 2:
            return  # a hot computer is slow for now, not for good
        remember(self.known)
        if self.known > SLOW and picked() != "caramel":
            raise TooSlow

    def say(self, text, mood, pauses):
        if self.known is None:
            self._speed(text)
        best, voice = None, SPEAKERS["caramel"][speaker("caramel")]
        for seed in self.SEEDS:
            audio = self.engine.speak(self.text(text, pauses), seed=seed, tone=self.TONES[mood], voice=voice)
            times, problems, badness = check(audio, text)
            if best is None or badness < best[2]:
                best = audio, times, badness
            if not problems:
                break
            log(f"take {seed}: {', '.join(problems)} in {text!r}")
        return hold(*trim(*best[:2]), text, pauses)


class Neutts:
    def __init__(self):
        from neutts import NeuTTSMini
        from .limits import threads

        folder = neutts_files()
        # Core ML versions of the model are not shipped: the CPU is 30 times faster than speech already.
        self.model = NeuTTSMini(str(folder), seed=0, n_threads=threads(), neural_engine="off", telemetry=False)
        transcripts = json.loads((folder / "moods.json").read_text())
        for mood in MOODS:
            self.model.add_voice(mood, folder / f"{mood}.mtv", transcripts[mood])

    def text(self, text, pauses):
        """It takes its time from punctuation: a comma becomes a full stop, a bare word gets a comma."""
        words = text.split()
        for i in pauses:
            if words[i][-1].isalpha():
                words[i] += ","
            else:
                words[i] = words[i].rstrip(".,?!:;-") + "."
                words[i + 1] = words[i + 1][:1].upper() + words[i + 1][1:]
        return " ".join(words)

    def say(self, text, mood, pauses):
        from .loudness import polish

        audio, spoken = self.model.infer_with_words(self.text(text, pauses), speaker=SPEAKERS["neutts"][speaker("neutts")] or mood)
        return hold(*trim(polish(audio, self.model.sample_rate), match_words(text, spoken)), text, pauses)


def match_words(text, spoken):
    """Hang the narrator's own word times on the words of the script; words it reads differently are left out, and
    the film places those between their neighbours."""
    letters = [re.sub(r"[^a-z']", "", w.text.lower()) for w in spoken]
    times, at = [], 0
    for word, want in tokens(text):
        found = next((i for i in range(at, min(at + 4, len(letters))) if letters[i] == want), None)
        if found is not None:
            times.append({"word": word, "start": spoken[found].start, "end": spoken[found].end})
            at = found + 1
    if not times:
        if not spoken:
            raise RuntimeError("The narrator returned no word times")
        times = [{"word": tokens(text)[0][0], "start": spoken[0].start, "end": spoken[-1].end}]
    return times


_current = None
_said_as = None  # who spoke the lines that are kept
atexit.register(lambda: release())  # before Python takes the libraries away from under NeuTTS


def narrator():
    """The loaded narrator. Stays loaded until `release`."""
    global _current
    if _current is None:
        name, reason = choose()
        log(f"narrator {name} ({reason})")
        start = time.monotonic()
        _current = Caramel() if name == "caramel" else Neutts()
        if name == "caramel":
            _aligner()
        log(f"{name} loaded in {time.monotonic() - start:.1f} s")
    return _current


@lru_cache(maxsize=40)  # a rewritten line or a retried scene costs only what changed
def _say(text, mood, pauses):
    global _current
    loaded = narrator()
    try:
        return loaded.say(text, mood, pauses)
    except TooSlow:
        log("Caramel is too slow here; using NeuTTS from now on")
        try:
            _current = Neutts()
        except Exception as error:  # no NeuTTS to fall back on: late narration beats none
            log(f"NeuTTS is not available ({error}); staying with Caramel")
            loaded.known = 0
    return _current.say(text, mood, pauses)


def say(text, mood, pauses):
    """(clip, word times) for one line, at `SAMPLE_RATE`."""
    global _said_as
    now = (picked(), *map(speaker, NARRATORS))
    if _current is not None and _said_as and now != _said_as:
        if now[0] == _said_as[0]:
            _say.cache_clear()  # the same voice, another speaker
        else:
            release()  # another voice was picked in Settings
    _said_as = now
    return _say(text, mood, tuple(pauses))


def release():
    global _current
    if _current is None:
        return
    _current = None
    _aligner.cache_clear()
    _say.cache_clear()
    gc.collect()
    if "mlx.core" in sys.modules:
        sys.modules["mlx.core"].clear_cache()
    log("unloaded")


if __name__ == "__main__":
    download()
