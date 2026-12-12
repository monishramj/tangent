import { z } from "zod";

// An ordered sample and an optional increase to its maximum. Keep the middle
// observation fixed so the learner can follow it through the change.
const observation = z.number().int().min(-9999).max(9999);
export const sample = {
  values: z.array(observation).min(3).max(7),
  raiseTo: observation.optional(),
  motif: z.enum(["cards", "bags"]).default("cards"),
};
type Sample = { values: number[]; raiseTo?: number };
export function canRaise({ values, raiseTo }: Sample) {
  return raiseTo === undefined || raiseTo > Math.max(...values);
}
export function averages({ values, raiseTo }: Sample, step: number) {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length, mid = Math.floor(n / 2);
  const delta = step >= 3 && raiseTo !== undefined ? raiseTo - sorted[n - 1] : 0;
  sorted[n - 1] += delta;
  const median = (sorted[mid] + sorted[Math.floor((n - 1) / 2)]) / 2;
  return { sorted, median, mean: sorted.reduce((a, b) => a + b, 0) / n, delta };
}
export const decimal = (v: number) => v === Number(v.toFixed(2)) ? String(v) : "≈" + v.toFixed(2);
