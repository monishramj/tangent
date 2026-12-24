// Small chalk drawings, one per course (plain SVG), and the stickman (the films' own drawing).
import { useEffect, useRef } from 'react';
import { blink, drawMascot, LOADER, LOADERS, LOOK, paintShapes, STATES, type Shape } from '@motion/film/mascot';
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
/** The film's stickman, alive: `sit` on the edge of something, `stand`, or only his face while work is going on (`load`). */
const mascotViews = {
  sit: { box: [0, 0, 150, 240], draw: (t: number) => drawMascot(blink(STATES.sit(t), t)) },
  stand: { box: [0, -8, 150, 208], draw: (t: number) => drawMascot(blink(STATES.idle(t), t)) },
  load: { box: [-62, -62, 124, 124], draw: (t: number) => LOADERS[LOADER](t, LOOK) },
} satisfies Record<string, { box: number[]; draw: (t: number) => Shape[] }>;
export function Stickman({ height, className, view }: { height: number; className?: string; view: keyof typeof mascotViews }) {
  const canvas = useRef<HTMLCanvasElement>(null), { box: [x, y, w, h] } = mascotViews[view], width = height * w / h;
  useEffect(() => {
    const el = canvas.current!, ctx = typeof CanvasRenderingContext2D === 'undefined' ? null : el.getContext('2d');
    if (!ctx) return;
    const scale = Math.max(2, devicePixelRatio) * height / h, start = performance.now();
    el.width = Math.ceil(w * scale); el.height = Math.ceil(h * scale);
    const paint = (t: number) => { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, el.width, el.height); ctx.setTransform(scale, 0, 0, scale, -x * scale, -y * scale); paintShapes(ctx, mascotViews[view].draw(t), '#101112'); };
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
