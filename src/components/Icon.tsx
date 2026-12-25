import { COLUMNS, ICONS } from "./icons/names";

export type IconName = (typeof ICONS)[number];
const ROWS = Math.ceil(ICONS.length / COLUMNS);

/** A chalk icon in the text's colour, cut out of icons.png. Decorative only: the owning button carries the accessible name. */
export default function Icon({ icon, size = 24, className = "" }: { icon: IconName; size?: number; className?: string }) {
  const i = ICONS.indexOf(icon), at = `${(i % COLUMNS) / (COLUMNS - 1) * 100}% ${Math.floor(i / COLUMNS) / (ROWS - 1) * 100}%`;
  return <svg data-icon={icon} width={size} height={size} className={`icon ${className}`} style={{ WebkitMaskPosition: at, maskPosition: at }} aria-hidden="true" focusable="false" />;
}
