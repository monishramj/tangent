"""Narration for one scene: every line (beat) spoken on its own, joined with the pauses the caller asks for.

Each line then has a real pause after it, and the client can cut beats at the returned segment boundaries instead of
by counting words. `voices` decides who speaks and hands back a clip with its word times.
"""

import re
import sys
import threading
from contextlib import redirect_stdout

from . import voices

DEFAULT_GAP_SEC = 0.45
MAX_GAP_SEC = 5.0
IDLE_SEC = 300  # a loaded narrator holds gigabytes; give them back when no scene has needed it for a while


def layout_segments(lengths, gap_samples):
    """Return speech spans and total samples, including any trailing silence.

    A scalar adds silence only between segments. A list adds silence after each segment.
    """
    gaps = gap_samples
    if not isinstance(gaps, list):
        gaps = [gaps] * (len(lengths) - 1) + [0] if lengths else []
    spans, at = [], 0
    for n, gap in zip(lengths, gaps, strict=True):
        spans.append((at, at + n))
        at += n + gap
    return spans, at


def merge_alignments(per_segment, spans, sample_rate=voices.SAMPLE_RATE):
    """Shift each segment's local word times by its start; returns (words, segments) in seconds."""
    words, segments = [], []
    for seg_words, (start, end) in zip(per_segment, spans, strict=True):
        offset = start / sample_rate
        segments.append({"start": round(offset, 3), "end": round(end / sample_rate, 3)})
        words.extend({"word": w["word"], "start": round(w["start"] + offset, 3),
                      "end": round(w["end"] + offset, 3)} for w in seg_words)
    return words, segments


def _params(params):
    if not isinstance(params, dict):
        raise ValueError("params must be an object")
    if not isinstance(params.get("out_path"), str) or not params["out_path"].strip():
        raise ValueError("out_path must be a non-empty string")
    segments = params.get("segments")
    if segments is None:  # back-compat: one segment
        if not isinstance(params.get("text"), str) or not params["text"].strip():
            raise ValueError("text must be a non-empty string")
        segments = [params["text"]]
    if not isinstance(segments, list) or not segments:
        raise ValueError("segments must be a non-empty list of strings")
    for i, seg in enumerate(segments):
        if not isinstance(seg, str) or not seg.strip():
            raise ValueError(f"segment {i} must be a non-empty string")
        if re.search(r"[<>\[\](){}]", seg):  # narrators read brackets as directions
            raise ValueError(f"segment {i} must be plain words")
        if not voices.tokens(seg):
            raise ValueError(f"segment {i} must contain English words for alignment")
    moods = params.get("moods", ["calm"] * len(segments))
    if not isinstance(moods, list) or len(moods) != len(segments) or any(m not in voices.MOODS for m in moods):
        raise ValueError(f"moods must have one of {', '.join(voices.MOODS)} per segment")
    pauses = params.get("pauses", [[] for _ in segments])
    if not isinstance(pauses, list) or len(pauses) != len(segments) or any(
            not isinstance(p, list) or any(isinstance(i, bool) or not isinstance(i, int) or not 0 <= i < len(seg.split()) - 1 for i in p)
            for p, seg in zip(pauses, segments)):
        raise ValueError("pauses must list, per segment, the words to pause after")
    gap = params.get("gap_sec", DEFAULT_GAP_SEC)
    gaps = gap if isinstance(gap, list) else [gap]
    if isinstance(gap, list) and len(gap) != len(segments):
        raise ValueError("gap_sec must have one entry per segment")
    if any(isinstance(g, bool) or not isinstance(g, (int, float)) or not 0 <= g <= MAX_GAP_SEC for g in gaps):
        raise ValueError(f"gap_sec values must be numbers between 0 and {MAX_GAP_SEC}")
    return segments, moods, pauses, gap


_speaking = threading.Lock()  # one generation at a time, and never an unload in the middle of one
_idle = None


class _Speaking:
    def __enter__(self):
        global _idle
        if _idle:
            _idle.cancel()
        _speaking.acquire()

    def __exit__(self, *_):
        global _idle
        _speaking.release()
        _idle = threading.Timer(IDLE_SEC, _unload)
        _idle.daemon = True
        _idle.start()


def _unload():
    if _speaking.acquire(blocking=False):
        try:
            with redirect_stdout(sys.stderr):
                voices.release()
        finally:
            _speaking.release()


def tts_warm(params, progress=lambda value: None):
    """Load the narrator while the script is still being written."""
    from .limits import limit_torch

    with _Speaking(), redirect_stdout(sys.stderr):
        limit_torch()
        voices.on_download = lambda: progress({"downloading": True})
        try:
            voices.narrator()
        finally:
            voices.on_download = lambda: None
    return "ready"


def tts_align(params, progress=lambda value: None):
    segments, moods, pauses, gap_sec = _params(params)

    # Model libraries print diagnostics; stdout belongs exclusively to JSON-lines RPC.
    with _Speaking(), redirect_stdout(sys.stderr):
        import numpy as np
        import soundfile as sf
        from .limits import limit_torch

        limit_torch()
        rate = voices.SAMPLE_RATE
        spoken = []
        for line in zip(segments, moods, pauses, strict=True):
            spoken.append(voices.say(*line))
            progress({"lines": len(spoken)})
        gap_samples = [round(gap * rate) for gap in gap_sec] if isinstance(gap_sec, list) else round(gap_sec * rate)
        layout, total = layout_segments([len(clip) for clip, _ in spoken], gap_samples)
        out = np.zeros(total, dtype=np.float32)
        for (clip, _), (start, end) in zip(spoken, layout, strict=True):
            out[start:end] = clip
        words, segs = merge_alignments([times for _, times in spoken], layout)
        sf.write(params["out_path"], out, rate, format="WAV")
    return {"wav_path": params["out_path"], "sec": total / rate, "words": words, "segments": segs}
