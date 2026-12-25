// Small chalk drawings, one per course (plain SVG), and the stickman (the films' own drawing).
import { useEffect, useRef } from 'react';
import { blink, drawLoading, drawMascot, paintShapes, STATES, type Shape } from '@motion/film/mascot';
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
  integral: ['Integral', 'M22 8c0-5-6-5-6 0V28c0 5-6 5-6 0'],
  sum: ['Sum', 'M25 10V6H7L17 18 7 30H25V26'],
  pi: ['Pi', 'M5 11Q7 8 10 8H28M12 8C12 18 11 24 8 29M21 8V25q0 4 5 3'],
  bell: ['Bell curve', 'M3 30H29M4 27C12 27 11 8 16 8s4 19 12 19M16 13V30'],
  cube: ['Cube', 'M16 4 28 11V25L16 32 4 25V11zM4 11 16 18 28 11M16 18V32'],
  code: ['Code', 'M10 10 3 18 10 26M22 10 29 18 22 26M18.5 7 13.5 29'],
  database: ['Database', 'M27 9c0 3-5 5-11 5S5 12 5 9s5-5 11-5 11 2 11 5zM5 9V27c0 3 5 5 11 5s11-2 11-5V9M5 18c0 3 5 5 11 5s11-2 11-5'],
  network: ['Network', 'M14.5 10 8.5 22M17.5 10 23.5 22M10 25H22M19 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM10 25a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM28 25a3 3 0 1 1-6 0 3 3 0 0 1 6 0z'],
  robot: ['Robot', 'M5 13H27V30H5zM16 13V6M11 20h.5M21 20h.5M12 25H20'],
  bolt: ['Lightning', 'M18 4 7 20H15L13 32 25 15H17z'],
  wave: ['Wave', 'M3 18C5 7 9 7 11.7 18S18 29 20.3 18 27 7 29 18'],
  dna: ['DNA', 'M9 4C9 12 23 13 23 20S9 26 9 32M23 4C23 12 9 13 9 20s14 6 14 12M11 8H21M11 28H21'],
  leaf: ['Leaf', 'M9 27C3 14 14 5 28 6c1 14-7 24-19 21zM5 32 19 15'],
  heart: ['Heart', 'M16 31C6 24 3 18 3 13a6.5 6.5 0 0 1 13-2 6.5 6.5 0 0 1 13 2c0 5-3 11-13 18z'],
  medicine: ['Medicine', 'M12 5H20V14H28V22H20V31H12V22H4V14H12z'],
  microscope: ['Microscope', 'M11 7 17 5 20 16 14 18zM19 11c8 3 8 14 1 20M5 31H27M8 23H18'],
  planet: ['Planet', 'M24 18a8 8 0 1 1-16 0 8 8 0 0 1 16 0zM9 22C4 26 2 28.5 3 29.5 5 31 14 27 21 21S31 9 29 7.5C28 6.5 25 8 22.5 10'],
  mountain: ['Mountain', 'M2 30 12 9 18 21 22 15 30 30zM8 17 12 20 15.5 16'],
  bridge: ['Bridge', 'M2 26H30M8 8V31M24 8V31M2 19Q7 17 8 8 16 29 24 8 25 17 30 19'],
  scales: ['Scales', 'M16 5V31M9 31H23M6 10H26M6 10 2 21H10zM26 10 22 21H30z'],
  hourglass: ['Hourglass', 'M8 4H24M8 32H24M10 4V9c0 5 4 6 4 9s-4 4-4 9v5M22 4V9c0 5-4 6-4 9s4 4 4 9v5'],
  speech: ['Speech bubble', 'M4 6H28V25H16L9 31V25H4zM11 12H21M11 18H18'],
  mask: ['Theatre mask', 'M5 7Q16 12 27 7V18C27 26 21 31 16 32 11 31 5 26 5 18zM10 17H13M19 17H22M11 23Q16 28 21 23'],
  music: ['Music', 'M11 27V8L26 5V24M11 27a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0zM26 24a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z'],
  palette: ['Paint', 'M16 5C8 5 3 11 3 18s5 13 12 13c3 0 3-2 2-4s0-4 3-4h4c3 0 5-2 5-6C29 10 23 5 16 5zM10 15h.5M15 11h.5M21 13h.5'],
  camera: ['Camera', 'M4 11H10L12 7H20L22 11H28V29H4zM21 19.5a5 5 0 1 1-10 0 5 5 0 0 1 10 0z'],
  bulb: ['Idea', 'M11 26C11 21 6 19 6 13.5a10 10 0 0 1 20 0C26 19 21 21 21 26zM12 31H20M16 26V18'],
  people: ['People', 'M15 11a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM3 29V25q0-6 8-6t8 6v4M21 8a4 4 0 0 1 0 7M23 20q6 1 6 6v3'],
} as const;
export type Drawing = keyof typeof PATHS;
export const drawings = Object.keys(PATHS) as Drawing[];
export const drawingLabel = (d: Drawing) => PATHS[d][0];

const GUESSES: [Drawing, RegExp][] = [
  ['matrix', /linear|matri/], ['bell', /\bstat|probab/], ['database', /database|\bsql\b/], ['robot', /robot|artificial|machine learn|\bai\b/], ['network', /network|graph theor/], ['bars', /data (?:sci|ana|vis|min)/], ['tree', /algorithm|data struct|discrete|\bcs ?2\d\d/],
  ['wave', /signal|acoust|wave/], ['bolt', /electr|circuit/], ['code', /program|software|web dev/], ['chip', /comput|architect|\bcs\b|digital/],
  ['mind', /psych|neuro|philos|cognit/], ['dna', /genetic|genom/], ['leaf', /plant|botan|ecolog|environment/], ['medicine', /medic|nurs|pharm|health/], ['heart', /anatom|physiol|cardio/], ['cell', /bio|immun|cell/], ['flask', /chem|\bchm/],
  ['planet', /astro|space|planet/], ['atom', /physic|quantum|mechanic|thermo|\bphys/], ['bridge', /civil|structur|statics|material/], ['mountain', /geolog|earth/],
  ['coins', /econ|financ|account|business|market|management/], ['scales', /law|legal|ethic|justice/], ['column', /\bhist|politic|govern|classic/], ['people', /sociol|anthrop|social/], ['globe', /geo|world|climate/],
  ['music', /music/], ['mask', /theat|drama/], ['camera', /photo|film|cinema/], ['palette', /\bart\b|design|paint/], ['speech', /language|spanish|french|german|chinese|japanese|commun|linguist/], ['pen', /english|writ|literat/],
  ['integral', /integral|calc(?:ulus)? (?:ii|2)\b/], ['curve', /calc|math|analysis|differential|algebra|trig|\bma ?\d/],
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
/** The film's stickman, alive: `sit` on the edge of something, `stand`, or only his face while work is going on (`load`). */
const mascotViews = {
  sit: { box: [0, 0, 150, 240], draw: (t: number) => drawMascot(blink(STATES.sit(t), t)) },
  stand: { box: [0, 0, 150, 200], draw: (t: number) => drawMascot(blink(STATES.idle(t), t)) },
  load: { box: [-62, -62, 124, 124], draw: (t: number) => drawLoading(t) },
} satisfies Record<string, { box: number[]; draw: (t: number) => Shape[] }>;
export function Stickman({ height, className, view }: { height: number; className?: string; view: keyof typeof mascotViews }) {
  const canvas = useRef<HTMLCanvasElement>(null), { box: [x, y, w, h] } = mascotViews[view], width = height * w / h;
  useEffect(() => {
    const el = canvas.current!, ctx = typeof CanvasRenderingContext2D === 'undefined' ? null : el.getContext('2d');
    if (!ctx) return;
    const scale = Math.max(2, devicePixelRatio) * height / h, start = performance.now();
    el.width = Math.ceil(w * scale); el.height = Math.ceil(h * scale);
    const paint = (t: number) => { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, el.width, el.height); ctx.setTransform(scale, 0, 0, scale, -x * scale, -y * scale); paintShapes(ctx, mascotViews[view].draw(t)); };
    paint(.45); // open eyes: also what someone who asked for less motion sees
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // A few pictures per second are enough at this size, and none while he is scrolled away.
    const every = 1000 / (view === 'load' ? 24 : 12);
    let last = 0, frame = 0;
    const tick = (now: number) => { frame = requestAnimationFrame(tick); if (now - last >= every - 4) { last = now; paint(.45 + (now - start) / 1000); } };
    const seen = new IntersectionObserver(entries => { cancelAnimationFrame(frame); if (entries[entries.length - 1].isIntersecting) frame = requestAnimationFrame(tick); });
    seen.observe(el);
    return () => { cancelAnimationFrame(frame); seen.disconnect(); };
  }, [view, height, x, y, w, h]);
  return <canvas ref={canvas} className={className} style={{ width, height }} aria-hidden="true" />;
}
