import type { ReactNode } from "react";

// One pass of chalk around a number: the ends overlap and miss each other a little, like a circle drawn by hand.
const RINGS = ["M23 4.5C13 1.5 4 8 3.6 18.5S11 36.6 21 36.4 37 28 36.4 18.6 29 4.6 17.4 4.2", "M17 3.8C7.5 5 2.8 13 4 22s9.5 14.8 18.2 14S37.5 27 36 17 26 2.6 13.5 5.6"];

export type ChalkTone = "empty" | "full" | "now";
/** A number or mark inside a chalk circle: empty, filled in, or the one that is on now. */
export default function ChalkCircle({ children, tone = "empty", turn = 0, size = 32 }: { children?: ReactNode; tone?: ChalkTone; turn?: number; size?: number }) {
  return <span aria-hidden className="chalk-circle round" data-tone={tone} style={{ width: size, height: size }}>
    <svg viewBox="0 0 40 40" fill="none"><path d={RINGS[turn % RINGS.length]} /></svg>
    <span>{children}</span>
  </span>;
}
