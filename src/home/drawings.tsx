// Small chalk drawings: one per course, and the stickman. All plain SVG.
const PATHS = {
  book: ['Book', 'M16 8C12 5 8 5 3 6v22c5-1 9-1 13 2 4-3 8-3 13-2V6c-5-1-9-1-13 2zM16 8v22'],
  curve: ['Curve', 'M5 6Q16 46 27 6M3 27H29M18 34 30 10'],
  matrix: ['Matrix', 'M9 5H4v26h5M23 5h5v26h-5M12 12h.5M20 12h.5M12 18h.5M20 18h.5M12 24h.5M20 24h.5'],
  bars: ['Bar chart', 'M4 5V31H29M10 31V21M17 31V12M24 31V17'],
  chip: ['Chip', 'M4 11H28V25H4zM12 11V25M20 11V25M8 4v3M16 4v3M24 4v3M8 29v3M16 29v3M24 29v3'],
  tree: ['Tree', 'M16 11 8 19M16 11 24 19M8 25 5 30M8 25 12 30M16 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM8 19a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM24 19a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'],
  cell: ['Cell', 'M24 18a8 8 0 1 1-16 0 8 8 0 0 1 16 0zM16 10V4M16 26v6M8 18H2M24 18h6M10 12 6 8M22 12l4-4M10 24l-4 4M22 24l4 4'],
  flask: ['Flask', 'M12 5H20M13.5 5V14L5 29q-1 3 2 3H25q3 0 2-3L18.5 14V5M9 23H23'],
  atom: ['Atom', 'M16 18h.5M16 12c8 0 14 3 14 6s-6 6-14 6-14-3-14-6 6-6 14-6zM21.2 15c4 7 4.4 13.5 1.8 15s-8.2-2.5-12.2-9.5S6 7 8.6 5.5 17 8 21.2 15z'],
  globe: ['Globe', 'M29 18a13 13 0 1 1-26 0 13 13 0 0 1 26 0zM3 18H29M16 5c-8 8-8 18 0 26M16 5c8 8 8 18 0 26'],
  coins: ['Coins', 'M4 26 12 17 18 22 28 9M21 9H28V16M4 32H28'],
  column: ['Column', 'M4 11 16 4 28 11zM8 15V27M16 15V27M24 15V27M4 31H28'],
  pen: ['Pen', 'M5 31 7 23 23 6q2-2 4 0t0 4L12 27zM20 9 24 13M17 31H28'],
  mind: ['Mind', 'M20 32V27h4q2 0 2-3V21l3-1-3-5C26 8 21 4 15 4 8 4 4 9 4 15c0 5 3 7 4 10v7M12 15q0-4 4-4t4 3q0 3-4 4v2'],
} as const;
export type Drawing = keyof typeof PATHS;
export const drawings = Object.keys(PATHS) as Drawing[];
export const drawingLabel = (d: Drawing) => PATHS[d][0];

const GUESSES: [Drawing, RegExp][] = [
  ['matrix', /linear|matri/], ['bars', /\bstat|probab|data/], ['tree', /algorithm|data struct|discrete|\bcs ?2\d\d/], ['chip', /comput|architect|program|software|\bcs\b|electr|circuit|digital/],
  ['cell', /bio|immun|cell|anatom|physiol|genetic|medic|nurs/], ['flask', /chem|\bchm/], ['atom', /physic|quantum|mechanic|thermo|\bphys/], ['mind', /psych|neuro|philos|cognit/],
  ['coins', /econ|financ|account|business|market|management/], ['column', /\bhist|politic|law|govern|classic|\bart\b/], ['globe', /geo|earth|environment|world|climate|astronom/], ['pen', /english|writ|literat|language|spanish|french|german|commun/],
  ['curve', /calc|math|analysis|differential|algebra|trig|\bma ?\d/],
];
/** The course's saved drawing, else one that fits its name (older courses saved an emoji). */
export function courseDrawing(name: string, saved?: string): Drawing {
  if (saved && saved in PATHS) return saved as Drawing;
  const text = name.toLowerCase();
  return GUESSES.find(([, fits]) => fits.test(text))?.[0] ?? 'book';
}
export function CourseDrawing({ drawing, size = 19, stroke = 3 }: { drawing: Drawing; size?: number; stroke?: number }) {
  return <svg className="tl-drawing" viewBox="0 0 32 36" width={size} height={size * 36 / 32} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[drawing][1]} /></svg>;
}
/** The film's stickman, standing still. */
/** `busy`: he walks on the spot, for work that is going on. */
export function Stickman({ height, className, busy }: { height: number; className?: string; busy?: boolean }) {
  return <svg className={className} data-busy={busy || undefined} viewBox="0 0 150 200" height={height} width={height * .75} aria-hidden="true">
    <g fill="none" strokeLinecap="round"><path className="tl-leg-b" d="M70 156 62 192" stroke="#C9C9C7" strokeWidth="13" /><path className="tl-leg-a" d="M80 156 90 192" stroke="#F5F5F4" strokeWidth="13" /><path className="tl-arm-b" d="M72 132 48 154" stroke="#C9C9C7" strokeWidth="11" />
      <path d="M75 118V158" stroke="#F5F5F4" strokeWidth="15" /><path className="tl-arm-a" d="M78 132 104 152" stroke="#F5F5F4" strokeWidth="11" /><circle className="tl-head" cx="75" cy="64" r="60" fill="#F5F5F4" /></g>
    <g className="tl-head"><ellipse cx="62" cy="72" rx="7.5" ry="12" fill="#0C0C0D" /><ellipse cx="106" cy="72" rx="7.5" ry="12" fill="#0C0C0D" /><path d="M76 93Q84 101 92 93" fill="none" stroke="#0C0C0D" strokeWidth="4.5" strokeLinecap="round" /></g>
  </svg>;
}
