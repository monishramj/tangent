import type { ReactNode } from "react";

export type ChalkTone = "empty" | "full" | "now";
/** A number or mark inside a chalk circle (rings.png): empty, filled in, or the one that is on now. */
export default function ChalkCircle({ children, tone = "empty", turn = 0, size = 32 }: { children?: ReactNode; tone?: ChalkTone; turn?: number; size?: number }) {
  const at = `${(turn % 2 * 2 + +(tone === "full")) / 3 * 100}% 0`;
  return <span aria-hidden className="chalk-circle round" data-tone={tone} style={{ width: size, height: size }}>
    <i style={{ WebkitMaskPosition: at, maskPosition: at }} />
    <span>{children}</span>
  </span>;
}
