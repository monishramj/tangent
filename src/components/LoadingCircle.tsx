export default function LoadingCircle({ label, size = 28 }: { label: string; size?: number }) {
  return <span role="status" aria-label={label} className="chalk-spinner fade-in fade-in-late" style={{ width: size, height: size }}>
    <i aria-hidden="true" />
  </span>;
}
