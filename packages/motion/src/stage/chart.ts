import type { SceneObject } from "../dsl/schema";
import type { ObjState } from "./scene";
import { clamp01, ease, staggerProgress } from "./motion";

export type Chart = Extract<SceneObject, { type: "chart" }>;

/** Local coordinates. Every frame uses the same scale, even before the
 * extremes have been narrated. Negative values fall below the zero line. */
export function chartScale(values: number[], height: number, max = 0) {
  const lo = Math.min(0, ...values), hi = Math.max(0, max, ...values);
  const span = hi - lo || 1;
  const y = (value: number) => height * (.5 - (value - lo) / span);
  return { zero: y(0), y };
}

/** A timed chart grows one observation at a time. For older saved lessons
 * and charts without spoken cues the create event still drives every point.
 * A line traverses one interval per observation, regardless of its slope. */
export function chartProgress(chart: Chart, s: ObjState, i: number) {
  const n = chart.values.length, reveal = s.reveal ?? 1;
  if (chart.timed) {
    const shown = typeof s.snap === "number" ? s.snap : 1;
    if (i + 1 !== shown) return Number(i < shown);
    return shown === 1 ? ease(reveal, "outExpo") : s.snapP ?? 1;
  }
  return chart.kind === "line" ? clamp01(reveal * n - i)
    : ease(staggerProgress(reveal, i, n, s.gap), "outExpo");
}

export const chartLabelProgress = (chart: Chart, i: number, p: number) =>
  chart.kind === "line" && i > 0 ? clamp01((p - .9) * 10) : clamp01(p * 1.6);

