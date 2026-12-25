import { useId } from "react";
import { setStepPreference, stepPreference, useStepPreference, type StepPreference } from "@/displayPreferences";

/** The size as people read it: 100% is the usual one. */
export const sizeLabel = (p: StepPreference, value: number) => value === p.initial ? "Normal" : `${Math.round(value / p.initial * 100)}%`;

/** A small A, a stop for every size, a big A. Stops jump, the letters go one step. */
export default function SizeSlider({ label, size }: { label: string; size: StepPreference }) {
  const value = useStepPreference(size), name = useId();
  const stops = Array.from({ length: (size.max - size.min) / size.step + 1 }, (_, i) => size.min + i * size.step);
  return <span className="ui-size" role="radiogroup" aria-label={label}>
    <button type="button" aria-label={`${label}: smaller`} disabled={value === size.min} onClick={() => stepPreference(size, -1)}>A</button>
    <span>{stops.map(stop => <input key={stop} type="radio" name={name} aria-label={sizeLabel(size, stop)} title={sizeLabel(size, stop)}
      checked={stop === value} onChange={() => setStepPreference(size, stop)} />)}</span>
    <button type="button" aria-label={`${label}: bigger`} disabled={value === size.max} onClick={() => stepPreference(size, 1)}>A</button>
  </span>;
}
