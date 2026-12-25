type Shape = "card" | "folder" | "row" | "page" | "line" | "frame";

export default function ChalkPlaceholder({ label, shape, count = 1, className = "" }: {
  label?: string; shape: Shape; count?: number; className?: string;
}) {
  return <span role={label ? "status" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
    className={`chalk-placeholder fade-in fade-in-late ${className}`} data-shape={shape}>
    {Array.from({ length: count }, (_, i) => <span key={i} aria-hidden="true" />)}
  </span>;
}
