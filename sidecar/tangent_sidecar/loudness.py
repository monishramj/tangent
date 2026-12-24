"""Even loudness for every narrator, and the light polish NeuTTS gets.

`level` is Caramel-2's own mastering step (Copyright 2026 Cloudy Softwares Inc., Apache License 2.0; see
licenses/caramel), split out so both narrators end at the same loudness."""

import math

import numpy as np
import pyloudnorm as pyln
from scipy import ndimage, signal


def peak_eq(x, rate, hz, gain_db, q):
    w, a = 2 * math.pi * hz / rate, 10 ** (gain_db / 40)
    alpha, mid = math.sin(w) / (2 * q), -2 * math.cos(w)
    return signal.lfilter([1 + alpha * a, mid, 1 - alpha * a], [1 + alpha / a, mid, 1 - alpha / a], x)


def level(y: np.ndarray, rate: int, target_lufs: float = -16.0) -> np.ndarray:
    if np.max(np.abs(y)) < 0.001:
        return y.astype(np.float32)
    # Single-gain -16 LUFS normalization with smooth transient true-peak limiter (preserves natural dynamics)
    padded = np.pad(y, (0, max(0, round(rate * 0.4) - len(y))))
    with np.errstate(divide="ignore", invalid="ignore"):
        before = float(pyln.Meter(rate).integrated_loudness(padded))
    gain = min(24.0, target_lufs - before) if (np.isfinite(before) and before > -55.0) else 0.0
    size = rate // 1000
    peaks = np.maximum.reduceat(np.abs(y), np.arange(0, len(y), size))
    ceiling = 10.0 ** (-1.35 / 20.0)
    for _ in range(3):
        factor = 10.0 ** (gain / 20.0)
        trim = np.minimum(0.0, 20.0 * np.log10(ceiling / np.maximum(peaks * factor, 1e-9)))
        if trim.min() < 0.0:
            held = ndimage.minimum_filter1d(trim, 45, origin=10, mode="nearest")
            smooth = ndimage.gaussian_filter1d(held, 4, truncate=2.5, mode="nearest")
            env = np.interp(np.arange(len(y)) / size, np.arange(len(smooth)), smooth)
            out = y * (10.0 ** ((gain + env) / 20.0))
        else:
            out = y * factor
        out_pad = np.pad(out, (0, max(0, round(rate * 0.4) - len(out))))
        with np.errstate(divide="ignore", invalid="ignore"):
            after = float(pyln.Meter(rate).integrated_loudness(out_pad))
        if not np.isfinite(after) or not np.isfinite(before) or before <= -55.0 or gain >= 24.0 or (target_lufs - after) < 0.06:
            break
        gain = min(24.0, gain + target_lufs - after)
    peak = float(np.max(np.abs(out)))
    if peak > ceiling:
        out = out * (ceiling / peak)
    return out.astype(np.float32)


def polish(x: np.ndarray, rate: int) -> np.ndarray:
    """NeuTTS speaks at 24 kHz and a little flat: less mud, more presence, gentle compression, some air. Returns 48 kHz."""
    x = signal.resample_poly(np.asarray(x, dtype=np.float64), 48000 // rate, 1)
    rate = 48000
    x = signal.sosfilt(signal.butter(2, 75, btype="highpass", fs=rate, output="sos"), x)
    x = peak_eq(peak_eq(x, rate, 280, -1.5, 1.0), rate, 3200, 2.5, 0.9)
    # 2.2:1 above -22 dB, following the level with a 12 ms rise and a 160 ms fall.
    step = rate // 1000
    peaks = np.maximum.reduceat(np.abs(x), np.arange(0, len(x), step))
    env, follow = 0.0, np.empty(len(peaks))
    for i, p in enumerate(peaks):
        env += (p - env) * (1 - math.exp(-1 / (12 if p > env else 160)))
        follow[i] = env
    gain = np.minimum(0, (-22 - 20 * np.log10(np.maximum(follow, 1e-6))) * (1 - 1 / 2.2))
    x = x * 10 ** (np.interp(np.arange(len(x)) / step, np.arange(len(gain)), gain) / 20)
    # Harmonics of the top of the voice stand in for the band a 24 kHz recording cannot hold.
    top = signal.sosfilt(signal.butter(2, 5000, btype="highpass", fs=rate, output="sos"), x)
    air = signal.sosfilt(signal.butter(4, [7500, 16000], btype="bandpass", fs=rate, output="sos"), np.abs(top))
    return level(x + 0.5 * air, rate)
