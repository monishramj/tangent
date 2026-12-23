// Guarded free composition: a beat may carry `compose` (its own objects + word-anchored actions) next to its template.
// The model designs the picture a teacher would draw for that sentence; the house style still comes from the renderer.
// sanitizeCompose makes a composition safe to try (allowed types only, scoped ids, type-scale sizes, one accent);
// expandTemplates then checks the composed beat on its own and falls back to the template when it fails.
import { z } from "zod";
import { ACCENT, TYPE } from "../stage/motion";

export const Compose = z.object({ objects: z.array(z.record(z.string(), z.unknown())).min(1).max(12), actions: z.array(z.record(z.string(), z.unknown())).max(30).default([]) });
export type ComposeT = z.infer<typeof Compose>;

/** What a composition may draw. Data structures and computed visuals stay in their templates (correct by construction). */
export const COMPOSE_TYPES = new Set(["text", "KineticText", "shape", "arrow", "line", "icon", "emoji", "person", "counter", "Math", "chart", "numberline", "mark"]);
const REFS = ["target", "from", "to", "axes"] as const;

/** A composition made safe to try, or the reason it can't be. Ids are scoped to the beat (`c<b>_<id>`). */
export function sanitizeCompose(b: number, c: ComposeT): { objects: Record<string, unknown>[]; actions: Record<string, unknown>[] } | { error: string } {
  const ids = new Map<string, string>();
  for (const o of c.objects) {
    if (typeof o.id !== "string" || !/^[A-Za-z_][\w-]*$/.test(o.id)) return { error: `object without a valid id` };
    if (!COMPOSE_TYPES.has(String(o.type))) return { error: `type "${String(o.type)}" can't be composed; use its template` };
    if (ids.has(o.id)) return { error: `duplicate id "${o.id}"` };
    ids.set(o.id, `c${b}_${o.id}`);
  }
  const scope = (v: unknown) => typeof v === "string" && ids.has(v) ? ids.get(v) : v;
  let accents = 0;
  const objects = c.objects.map(o => {
    const out: Record<string, unknown> = { ...o, id: ids.get(o.id as string) };
    for (const k of REFS) if (k in out) out[k] = scope(out[k]);
    delete out.color; // the house palette: white, plus the accent on the one key object
    if (o.accent === true && accents++ === 0) out.color = ACCENT;
    delete out.accent;
    if (typeof out.size === "number" && (out.type === "text" || out.type === "KineticText")) out.size = Math.min(TYPE.display, Math.max(TYPE.caption, out.size));
    return out;
  });
  const actions = c.actions.map(a => { const out = { ...a }; for (const k of REFS) if (k in out) out[k] = scope(out[k]); return out; });
  // every object enters on a word: one the model forgot enters at the start of the beat rather than never
  for (const o of objects) if (!actions.some(a => a.do === "create" && a.target === o.id)) actions.push({ at: "@0", do: "create", target: o.id });
  return { objects, actions };
}

/** Every on-screen string and number of a composition (for the numeric grounding check). */
export function composeText(c: { objects?: Record<string, unknown>[] }): string[] {
  const out: string[] = [];
  for (const o of c.objects ?? []) {
    for (const k of ["text", "label", "sublabel"]) if (typeof o[k] === "string") out.push(o[k] as string);
    if (o.type === "counter" && typeof o.to === "number") out.push(`${o.prefix ?? ""}${o.to}${o.suffix ?? ""}`);
    if (o.type === "chart") for (const v of [...(o.labels as unknown[] ?? []), ...(o.values as unknown[] ?? [])]) out.push(String(v));
    if (o.type === "Math" && typeof o.tex === "string") out.push(o.tex);
  }
  return out;
}

export const COMPOSE_GUIDE = `Compose (bespoke pictures): for a beat where no template shows THIS sentence's idea as well as what a good teacher would sketch for it, add "compose":{"objects":[...],"actions":[...]} to the beat, keeping its template as the fallback (used if the composition fails a check). Think first: what single picture makes this sentence obvious? A process -> things moving along a path; a relation -> shapes linked by labelled arrows; growth -> something scaling up; a contrast -> two groups side by side; a misconception -> the wrong picture, then corrected. Build it up in the order the narration says it.
- 3-9 objects, one idea. Stage coords: x,y in 0..1 are the object's centre; keep everything inside x .07-.93, y .1-.9; nothing overlaps another object unless it sits inside a card/shape. Sizes are fractions of stage height: heading .06-.08, labels .04-.05 (never under .032), icons .1-.2, person .3-.5. Shape width is a fraction of stage width, height of stage height.
- Objects (each with a short unique "id"): text{text,size,weight?:"bold",align?:"left"|"center",maxW?} | shape{shape:"rect"|"circle"|"pill"|"diamond"|"hexagon"|"cylinder",x,y,width,height,label?,sublabel?,filled?} | arrow{from,to (ids or [x,y]),label?,route?:"straight"|"elbow"|"curve",dashed?} | line{from,to,weight?:"hair"|"bold"} | icon{name,size} | emoji{char,size} | person{pose,facing:"left"|"right",size} | counter{to,from?,prefix?,suffix?,size} | Math{tex,size} | chart{kind:"bar"|"line",labels,values,width,height} | numberline{min,max,step?,width?} | mark{target,mark:"underline"|"circle"|"strike"|"marker"}. Put "accent":true on the ONE key object. No colours otherwise.
- Actions, timed to words: {"at":"<exact phrase from say, or @0.4 = 40% through the beat>","do":"create","target":id,"style"?:"draw"|"pop"|"type"|"slide"|"grow"} for every object, in narration order; then move{to:[x,y]|id}, transform{scale?,rotate?}, highlight, indicate, pulse (dot along an arrow), pose{to} (person), fade{to}.
- Labels are short (<= 6 words); never put the narration itself on screen. Numbers on screen must be ones the narration says. Arrays, trees, stacks, queues, linked lists, graphs, tables and code use their templates (computed), never compose. No keep:true on the beat after a composed beat.`;
