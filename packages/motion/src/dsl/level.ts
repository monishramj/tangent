import { z } from "zod";

export const readings = {
  capacity: z.number().positive(),
  values: z.array(z.number().nonnegative()).min(2).max(5),
  unit: z.string().trim().min(1).max(10),
};

type Readings = { capacity: number; values: number[]; unit: string };
export const fits = ({ capacity, values, unit }: Readings) =>
  values.every(v => v <= capacity) && (unit !== "%" || capacity === 100) &&
  values.some(v => v !== values[0]);

/** Return the moving surface but label only real observations. The transition is
 * illustrative, not an assertion about the intermediate flow rate. */
export function levelAt(o: Readings, stage: number, progress = 1) {
  const i = Math.max(0, Math.min(o.values.length - 1, stage));
  const before = o.values[Math.max(0, i - 1)], after = o.values[i];
  const fill = (before + (after - before) * progress) / o.capacity;
  const unit = o.unit === "%" ? "%" : " " + o.unit;
  const label = (v: number) => String(v) + unit;
  return { fill, label: label(after), capacity: label(o.capacity), previous: i ? label(before) : undefined };
}
