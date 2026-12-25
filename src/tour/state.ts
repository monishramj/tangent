import { useSyncExternalStore } from 'react';

/** The first steps with the app, in order. */
export type Step = 'book' | 'video' | 'watch' | 'quiz';
export const steps: { id: Step; title: string; hint: string }[] = [
  { id: 'book', title: 'Add a book', hint: 'A PDF, a Word or PowerPoint file, or a photo of a page.' },
  { id: 'video', title: 'Make a video', hint: 'Open your book, tick a section, then press Make video.' },
  { id: 'watch', title: 'Watch it', hint: 'The first video shows you what its buttons do.' },
  { id: 'quiz', title: 'Answer a question', hint: 'The video stops now and then and asks you one.' },
];

/** `list`: the first steps show in the sidebar. `player`: the next video explains its buttons before it starts. */
export type Tour = { list: boolean; player: boolean; did: Step[] };
export const TOUR_KEY = 'tangent.tour';
const off: Tour = { list: false, player: false, did: [] };
let text: string | null | undefined, value: Tour | null = null;
/** Null until the app knows whether anyone has used it before. */
function read(): Tour | null {
  let now: string | null = null;
  try { now = localStorage.getItem(TOUR_KEY); } catch { return off; }
  if (now !== text) {
    text = now;
    try {
      const v = JSON.parse(now ?? 'null');
      value = v && typeof v === 'object' ? { list: v.list === true, player: v.player === true, did: steps.map(s => s.id).filter(id => Array.isArray(v.did) && v.did.includes(id)) } : null;
    } catch { value = off; }
  }
  return value;
}
export const getTour = () => read() ?? off;
export function setTour(change: Partial<Tour>) {
  try { localStorage.setItem(TOUR_KEY, JSON.stringify({ ...getTour(), ...change })); } catch { return; /* no tour without storage */ }
  window.dispatchEvent(new Event(TOUR_KEY));
}
/** The library has opened: someone new gets the tour, someone who already has books doesn't. */
export function startTour(isNew: boolean) { if (!read()) setTour({ list: isNew, player: isNew }); }
export function did(step: Step) { const now = getTour(); if (now.list && !now.did.includes(step)) setTour({ did: [...now.did, step] }); }

const subscribe = (listener: () => void) => { window.addEventListener(TOUR_KEY, listener); return () => window.removeEventListener(TOUR_KEY, listener); };
export const useTour = () => useSyncExternalStore(subscribe, getTour);
