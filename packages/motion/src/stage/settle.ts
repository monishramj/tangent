// Pure layout correctness: real (or estimated) bounds of every object on screen at the end of each beat, a reflow that
// moves content down when wrapped text grows into the item below (shrinking within the type floor when there is no room),
// and a check for overlapping siblings and out-of-frame content. One function serves three callers: templates (estimated
// metrics: deterministic, and the gate that fails a beat closed), the validator (check only), and the renderer (real
// font and KaTeX metrics, so a saved scene still settles on the machine that plays it).
import type { Scene, SceneObject } from "../dsl/schema";
import { layoutScene, type Measure, type Placed } from "./layout";
import { TYPE } from "./motion";

/** TeX size in em: [width, height]. */
export type TexMeasure = (tex: string) => [number, number];
export type Box = { id: string; x0: number; y0: number; x1: number; y1: number; role: "content" | "frame" };
export type LayoutIssue = { beat: number; id: string; other?: string; kind: "overlap" | "out-of-frame" | "too-long"; message: string };
/** dy/size/tex: changes to apply (stage fractions); hold: the height (fraction of h) each placed text was given, so a
 * renderer with other metrics can only shrink it, never grow it into its neighbour. */
export type Settled = { dy: Map<string, number>; size: Map<string, number>; tex: Map<string, string>; hold: Map<string, number>; issues: LayoutIssue[] };

export const REF_W = 1600, REF_H = 900; // reference stage (px) for the estimated, deterministic pass
const LH = 1.15, GAP = .018, TOL = .006, EDGE = .01;
export const MATH_FLOOR = TYPE.body; // a display equation never shrinks below body text; past it the beat fails closed

// Advance widths (em) of the system UI sans as WebKit measures it (calibrated in the dev showcase), bold with the
// renderer's -3% tracking. Unknown glyphs count as an "m"-ish wide char, so estimates err wide (never hide an overlap).
const W_REG: Record<string, number> = {}, W_BOLD: Record<string, number> = {};
const table = (s: string, out: Record<string, number>) => s.split("|").forEach(p => { out[p[0]] = Number(p.slice(1)) / 100; });
table("a50|b55|c50|d55|e51|f30|g55|h54|i21|j21|k49|l20|m80|n53|o53|p55|q55|r31|s47|t30|u53|v48|w72|x47|y49|z47|A64|B60|C69|D68|E55|F53|G71|H70|I22|J50|K60|L52|M83|N70|O73|P58|Q73|R60|S59|T58|U70|V63|W92|X63|Y61|Z62|061|144|257|359|460|558|662|755|860|962| 21|.21|,21|;21|:21|!27|?49|-43|+60|=60|(32|)32|/28|%81|#60|&67|*40|'25|\"40", W_REG);
table("a55|b60|c54|d60|e56|f36|g59|h58|i24|j24|k54|l24|m86|n58|o57|p59|q59|r36|s51|t36|u58|v53|w79|x53|y54|z51|A69|B64|C71|D70|E57|F55|G73|H73|I26|J56|K65|L54|M86|N71|O75|P62|Q75|R64|S63|T60|U71|V68|W97|X69|Y67|Z63|066|148|260|363|465|563|665|757|865|965| 20|.24|,24|;24|:24|!32|?53|-44|+65|=65|(38|)38|/30|%89|#64|&70|*45|'27|\"46", W_BOLD);
/** Deterministic text width (px) for the estimated pass; ~3% wide of WebKit's system font. */
export const estimateMeasure: Measure = (s, size, bold) => {
  const t = bold ? W_BOLD : W_REG;
  let w = 0;
  for (const ch of s) w += (t[ch] ?? (ch.charCodeAt(0) > 0x2000 ? .9 : .6)) - (bold ? .03 : 0);
  return w * size * 1.03;
};

// KaTeX (display mode) widths in em, calibrated against real renders; a recursive estimate, erring a few % wide.
const REL = new Set(["=", "<", ">", "\\le", "\\leq", "\\ge", "\\geq", "\\ne", "\\neq", "\\approx", "\\equiv", "\\sim", "\\to", "\\rightarrow", "\\Rightarrow", "\\Leftrightarrow", "\\iff", "\\implies", "\\in", "\\notin", "\\subset", "\\subseteq", "\\propto", "\\mapsto", "\\gets", "\\leftarrow"]);
const BIN = new Set(["+", "-", "\\cdot", "\\times", "\\pm", "\\mp", "\\div", "\\cup", "\\cap", "\\land", "\\lor", "\\oplus", "\\circ"]);
const FN = new Set(["log", "ln", "sin", "cos", "tan", "exp", "max", "min", "lim", "det", "gcd", "Pr", "arg", "mod", "deg"]);
const BIG = new Set(["sum", "prod", "int", "oint", "bigcup", "bigcap"]);
function group(s: string, i: number): [string, number] { // the {..} group or single token at i
  while (s[i] === " ") i++;
  if (s[i] === "{") { let d = 0, j = i; for (; j < s.length; j++) { if (s[j] === "{") d++; else if (s[j] === "}" && --d === 0) break; } return [s.slice(i + 1, j), j + 1]; }
  if (s[i] === "\\") { const m = /^\\([A-Za-z]+|.)/.exec(s.slice(i)); return [m ? m[0] : "\\", i + (m ? m[0].length : 1)]; }
  return [s[i] ?? "", i + 1];
}
function texLine(s: string): [number, number] {
  let w = 0, h = 1.46, prevAtom = false;
  for (let i = 0; i < s.length;) {
    const ch = s[i];
    if (ch === " " || ch === "&" || ch === "{" || ch === "}") { i++; continue; }
    if (ch === "^" || ch === "_") {
      const [g, j] = group(s, i + 1), [gw] = texLine(g); w += gw * .72; h = Math.max(h, 1.7); i = j; continue;
    }
    if (ch === "\\") {
      const m = /^\\([A-Za-z]+|.)/.exec(s.slice(i))!, name = m[1], cmd = m[0];
      i += cmd.length;
      if (name === "frac" || name === "dfrac" || name === "tfrac") {
        const [a, j] = group(s, i), [b, k] = group(s, j), [aw, ah] = texLine(a), [bw, bh] = texLine(b);
        w += Math.max(aw, bw) + .24; h = Math.max(h, (ah + bh) * .95); i = k; prevAtom = true; continue;
      }
      if (name === "sqrt") { const [a, j] = group(s, i), [aw, ah] = texLine(a); w += aw + .9; h = Math.max(h, ah + .15); i = j; prevAtom = true; continue; }
      if (["text", "mathrm", "textbf", "operatorname", "mathit", "mathsf", "texttt"].includes(name)) { const [a, j] = group(s, i); w += estimateMeasure(a, 1, name === "textbf") * 1.05; i = j; prevAtom = true; continue; }
      if (["mathbf", "vec", "hat", "bar", "overline", "tilde", "dot", "mathcal", "mathbb", "boldsymbol", "underline", "widehat"].includes(name)) { const [a, j] = group(s, i), [aw, ah] = texLine(a); w += aw * (name === "mathbf" ? 1.15 : 1); h = Math.max(h, ah + (name === "mathbf" ? 0 : .1)); i = j; prevAtom = true; continue; }
      if (BIG.has(name)) { // display limits sit over/under the symbol: width is the wider of the two
        let lw = 0;
        while (s[i] === "_" || s[i] === "^" || s[i] === " ") { if (s[i] === " ") { i++; continue; } const [g, j] = group(s, i + 1); lw = Math.max(lw, texLine(g)[0] * .72); i = j; h = Math.max(h, 3.6); }
        w += Math.max(1.5, lw) + .2; prevAtom = false; continue;
      }
      if (["left", "right", "displaystyle", "big", "Big", "bigg", "limits", "quad", "qquad", ",", ";", "!", ":"].includes(name)) { w += name === "quad" ? 1 : name === "qquad" ? 2 : name === "," ? .17 : name === ";" ? .28 : 0; continue; }
      if (REL.has(cmd)) { w += 1.34; prevAtom = false; continue; }
      if (BIN.has(cmd)) { w += prevAtom ? 1.22 : .78; prevAtom = false; continue; }
      if (FN.has(name)) { w += name.length * .55 + .17; prevAtom = true; continue; }
      if (name === "mid") { w += .84; prevAtom = false; continue; }
      if (name === "{" || name === "}" || name === "|") { w += .5; prevAtom = name !== "{"; continue; }
      if (name === "ldots" || name === "cdots" || name === "dots") { w += 1.2; prevAtom = true; continue; }
      if (name === "infty") { w += 1; prevAtom = true; continue; }
      w += .62; prevAtom = true; continue; // greek and other symbols
    }
    i++;
    if (ch === "=" || ch === "<" || ch === ">") { w += 1.34; prevAtom = false; }
    else if (ch === "+" || ch === "-") { w += prevAtom ? 1.22 : .78; prevAtom = false; }
    else if (ch === "(" || ch === ")" || ch === "[" || ch === "]" || ch === "|") { w += .39; prevAtom = ch !== "(" && ch !== "["; }
    else if (ch === ",") { w += .45; prevAtom = false; }
    else if (/[0-9.]/.test(ch)) { w += .5; prevAtom = true; }
    else if (/[A-Z]/.test(ch)) { w += .76; prevAtom = true; }
    else if (/[a-z]/.test(ch)) { w += .58; prevAtom = true; }
    else { w += .6; prevAtom = true; }
  }
  return [w, h];
}
/** Estimated KaTeX display size (em). Multi-line (aligned / \\) stacks lines. */
export const estimateTex: TexMeasure = tex => {
  const body = tex.replace(/\\begin\{[a-z*]+\}|\\end\{[a-z*]+\}/g, "");
  const lines = body.split(/\\\\/).map(texLine);
  const w = Math.max(...lines.map(l => l[0])) * 1.16; // KaTeX fonts (loaded) run ~13% wider than the glyph sums
  return [w, lines.length > 1 ? lines.reduce((a, l) => a + Math.max(1.2, l[1] - .26), 0) + .9 : lines[0][1]];
};

/** Break a long equation at its top-level relations (=, <, \le, ...) into an aligned stack: "a = b = c" -> a &= b \\ &= c;
 * with one relation, continue its right side at the top-level + or - nearest the middle. */
export function breakTex(tex: string): string | null {
  if (/\\begin|\\\\/.test(tex)) return null;
  const cuts: number[] = [];
  let depth = 0;
  for (let i = 0; i < tex.length; i++) {
    const ch = tex[i];
    if (ch === "{" || ch === "(" || ch === "[") depth++;
    else if (ch === "}" || ch === ")" || ch === "]") depth--;
    else if (depth === 0) {
      if (ch === "\\") { const m = /^\\[A-Za-z]+/.exec(tex.slice(i)); if (m && REL.has(m[0])) cuts.push(i); if (m) i += m[0].length - 1; }
      else if (ch === "=" || ch === "<" || ch === ">") cuts.push(i);
    }
  }
  if (cuts.length === 1) { // one relation: continue the right side on a second line at the top-level + or - nearest its middle
    const ops: number[] = [];
    let dep = 0;
    for (let i = cuts[0] + 1; i < tex.length; i++) {
      const ch = tex[i];
      if (ch === "{" || ch === "(" || ch === "[") dep++;
      else if (ch === "}" || ch === ")" || ch === "]") dep--;
      else if (dep === 0 && (ch === "+" || ch === "-") && /[\w)}\]]\s*$/.test(tex.slice(cuts[0] + 1, i))) ops.push(i);
    }
    if (!ops.length) return null;
    const mid = (cuts[0] + tex.length) / 2, at = ops.reduce((a, b) => Math.abs(b - mid) < Math.abs(a - mid) ? b : a);
    return `\\begin{aligned} ${tex.slice(0, cuts[0])}&${tex.slice(cuts[0], at)} \\\\ &\\quad ${tex.slice(at)} \\end{aligned}`;
  }
  if (cuts.length < 2) return null;
  const parts = [tex.slice(0, cuts[1]), ...cuts.slice(1).map((c, k) => tex.slice(c, cuts[k + 2]))];
  const first = parts[0].slice(0, cuts[0]) + "&" + parts[0].slice(cuts[0]);
  return `\\begin{aligned} ${[first, ...parts.slice(1).map(p => "&" + p)].join(" \\\\ ")} \\end{aligned}`;
}

const ROLELESS = new Set(["line", "arrow", "mark", "texture", "axes", "plot", "media"]);
const num = (v: unknown): v is number => typeof v === "number";

/** The objects on screen at the end of each speech beat (creates add; fades to 0 and squashes to scale 0 remove; partial
 * fades stay visible). moving: objects a move action carries elsewhere (their rest box isn't where they end up).
 * pans: the camera travels this beat, so content placed off the first view is meant to be there. */
export function frames(scene: Scene): { beat: number; ids: string[]; moving: Set<string>; pans: boolean }[] {
  const live = new Set<string>(), moving = new Set<string>(), out: ReturnType<typeof frames> = [];
  scene.beats.forEach((beat, b) => {
    if (!("say" in beat)) return;
    let pans = false;
    for (const a of beat.actions) {
      if (a.do === "camera" && ((a.x ?? .5) !== .5 || (a.y ?? .5) !== .5)) pans = true;
      const id = a.target?.split(/[.[]/)[0];
      if (!id) continue;
      if (a.do === "create") live.add(id);
      else if (a.do === "fade" && (a.to ?? 0) === 0) live.delete(id);
      else if (a.do === "transform" && (a.scale === 0 || a.scaleX === 0)) live.delete(id);
      else if (a.do === "move" && id === a.target) moving.add(id);
    }
    out.push({ beat: b, ids: [...live].filter(id => !moving.has(id)), moving: new Set(moving), pans });
  });
  return out;
}

/** The box (px) an object occupies at rest, or null when it doesn't take part (connectors, marks, small dots, overlays). */
export function boxOf(o: SceneObject, p: Placed | undefined, w: number, h: number, m: Measure, tex: TexMeasure, size?: number): Box | null {
  const r = o as SceneObject & { overlay?: boolean; maxW?: number };
  if (r.overlay || ROLELESS.has(o.type)) return null;
  const x = (p?.x ?? (num(o.x) ? o.x : .5)) * w, y = (p?.y ?? (num(o.y) ? o.y : .5)) * h, auto = !!p?.auto;
  const box = (bw: number, bh: number, role: Box["role"] = "content", dx = 0): Box => ({ id: o.id, x0: x - bw / 2 + dx, y0: y - bh / 2, x1: x + bw / 2 + dx, y1: y + bh / 2, role });
  switch (o.type) {
    case "text": case "KineticText": {
      if (!p?.text || !p.fontSize) return null;
      const bold = o.type === "KineticText" || o.weight === "bold", lines = p.text.split("\n");
      const bw = Math.max(...lines.map(l => m(l, p.fontSize!, bold))), bh = lines.length * p.fontSize * LH;
      const edge = o.type === "text" && !auto ? o.align : undefined;
      return box(bw, bh, "content", edge === "left" ? bw / 2 : edge === "right" ? -bw / 2 : 0);
    }
    case "Math": { const fs = (size ?? o.size ?? .06) * h, [ew, eh] = tex(o.tex); return box(ew * fs, eh * fs); }
    case "shape": {
      const wide = o.shape === "rect" || o.shape === "pill" || o.shape === "parallelogram";
      let bw = (o.width ?? (wide ? .36 : .24 * h / w)) * w, bh = (o.height ?? .24) * h;
      if (auto && p?.cw) bw = Math.min(bw, p.cw * .88);
      if (auto && p?.ch) bh = Math.min(bh, p.ch * .8);
      if (o.label || o.sublabel) return box(bw, bh);
      return Math.min(bw, bh) > h * .07 && !o.ghost ? box(bw, bh, "frame") : null; // cards and panels hold content; small dots are marks
    }
    case "icon": case "emoji": { const S = (o.size ?? (o.type === "icon" ? .14 : .16)) * h; return box(S, S * (o.label ? 1.35 : 1)); }
    case "counter": {
      const fs = (o.size ?? .2) * h, digits = String(Math.round(Math.abs(o.to) * 10 ** o.decimals)).length + (o.decimals ? 1 : 0) + (o.to < 0 ? 1 : 0);
      return box(m(`${o.prefix ?? ""}${"0".repeat(digits)}${o.suffix ?? ""}`, fs, true), fs * 1.05);
    }
    case "person": { const H = (o.size ?? .38) * h; return box(H * .5, H); }
    default: {
      const ow = (o as { width?: unknown }).width, oh = (o as { height?: unknown }).height;
      if (!auto && num(ow) && num(oh) && num(o.x) && num(o.y)) return box(ow * w, oh * h);
      if (auto && p?.cw && p.ch) return box(p.cw * .9, p.ch * .8);
      return null;
    }
  }
}

const hits = (a: Box, b: Box, tol: number) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > tol && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > tol;
const inside = (cx: number, cy: number, f: Box) => cx > f.x0 && cx < f.x1 && cy > f.y0 && cy < f.y1;
const label = (o: SceneObject | undefined) => o && "text" in o && typeof o.text === "string" ? `"${o.text.slice(0, 40)}"` : o && o.type === "Math" ? `equation "${o.tex.slice(0, 40)}"` : `"${o?.id}"`;

/** Boxes of one frame's objects, with size overrides applied (text, KineticText and Math sizes). */
function frameBoxes(objs: SceneObject[], w: number, h: number, m: Measure, tex: TexMeasure, size: Map<string, number>, dy: Map<string, number>, texs = new Map<string, string>()) {
  const adj = objs.map(o => {
    const s = size.get(o.id), d = dy.get(o.id), t = texs.get(o.id);
    return s === undefined && d === undefined && t === undefined ? o
      : { ...o, ...(s !== undefined ? { size: s } : {}), ...(d !== undefined && num(o.y) ? { y: o.y + d } : {}), ...(t !== undefined ? { tex: t } : {}) } as SceneObject;
  });
  const placed = layoutScene(adj as never, w, h, m);
  const out = new Map<string, Box>();
  for (const o of adj) { const b = boxOf(o, placed.get(o.id), w, h, m, tex, size.get(o.id)); if (b) out.set(o.id, b); }
  return out;
}

/** Overlap and out-of-frame problems in a scene exactly as stored (no reflow): the validator's check. */
export function checkLayout(scene: Scene, m: Measure = estimateMeasure, tex: TexMeasure = estimateTex, w = REF_W, h = REF_H): LayoutIssue[] {
  const byId = new Map(scene.objects.map(o => [o.id, o])), issues: LayoutIssue[] = [], seen = new Set<string>();
  for (const f of frames(scene)) {
    const objs = f.ids.map(id => byId.get(id)).filter((o): o is SceneObject => !!o);
    const boxes = [...frameBoxes(objs, w, h, m, tex, new Map(), new Map()).values()].filter(b => b.role === "content");
    for (const b of boxes) {
      const k = `oof|${b.id}`;
      if (!f.pans && !seen.has(k) && (b.x0 < -EDGE * h || b.y0 < -EDGE * h || b.x1 > w + EDGE * h || b.y1 > h * (1 + EDGE))) {
        seen.add(k); issues.push({ beat: f.beat, id: b.id, kind: "out-of-frame", message: `${label(byId.get(b.id))} runs off the frame; shorten it or use fewer items` });
      }
    }
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const [a, b] = [boxes[i], boxes[j]], k = `ov|${a.id}|${b.id}`;
      if (seen.has(k) || !hits(a, b, TOL * h)) continue;
      seen.add(k); issues.push({ beat: f.beat, id: b.id, other: a.id, kind: "overlap", message: `${label(byId.get(b.id))} overlaps ${label(byId.get(a.id))}; shorten the text so it fits its slot` });
    }
  }
  return issues;
}

/**
 * Reflow, frame by frame (objects from earlier frames are fixed where they settled): equations shrink to their slot
 * width (never below MATH_FLOOR); content that wrapped into the item below pushes it (and anything under it) down;
 * if that runs off the frame or out of the card it started in, every text in the frame shrinks a step (never below
 * the caption size) and the frame is laid out again. What still doesn't fit is returned as issues (fail closed).
 */
/** canBreak: generation (may rewrite TeX, enforces floors, reports issues); false = playback of a stored scene (only moves and shrinks). */
export function settleScene(scene: Scene, m: Measure = estimateMeasure, tex: TexMeasure = estimateTex, w = REF_W, h = REF_H, canBreak = true): Settled {
  const byId = new Map(scene.objects.map(o => [o.id, o]));
  const dy = new Map<string, number>(), size = new Map<string, number>(), texs = new Map<string, string>(), hold = new Map<string, number>(), issues: LayoutIssue[] = [];
  const done = new Set<string>();
  for (const f of frames(scene)) {
    const objs = f.ids.map(id => byId.get(id)).filter((o): o is SceneObject => !!o);
    const fresh = objs.filter(o => !done.has(o.id));
    if (!fresh.length) continue;
    // equations: fit the slot width first (a slot is maxW of the stage width, default the safe width)
    for (const o of fresh) if (o.type === "Math") {
      const base = o.size ?? .06, [ew] = tex(o.tex), slot = ((o as { maxW?: number }).maxW ?? .9) * w, need = ew * base * h;
      if (need > slot) {
        let fit = base * slot / need;
        const broken = fit < MATH_FLOOR && canBreak ? breakTex(o.tex) : null; // past the floor: stack it at its relations
        if (broken) { texs.set(o.id, broken); fit = Math.min(base, base * slot / (tex(broken)[0] * base * h)); }
        size.set(o.id, canBreak ? Math.max(MATH_FLOOR, Math.min(base, fit)) : Math.min(base, fit)); // playback: shrink rather than overflow
        if (canBreak && fit < MATH_FLOOR) issues.push({ beat: f.beat, id: o.id, kind: "too-long", message: `${label(o)} is too long to fit the frame even at the smallest size; split it into shorter steps` });
      }
    }
    const textSize = (o: SceneObject) => size.get(o.id) ?? (o as { size?: number }).size ?? (o.type === "KineticText" ? .12 : .045);
    let trial = new Map<string, number>(), bad: LayoutIssue[] = [];
    for (let attempt = 0; attempt < 10; attempt++) {
      trial = new Map();
      const boxes = frameBoxes(objs, w, h, m, tex, size, dy, texs);
      const frameBox = [...boxes.values()].filter(b => b.role === "frame");
      const content = [...boxes.values()].filter(b => b.role === "content");
      const movable = (id: string) => !done.has(id) && num(byId.get(id)?.y); // auto-placed objects belong to the flow layout
      const fixed = content.filter(b => !movable(b.id)), mine = content.filter(b => movable(b.id)).sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1) || a.x0 - b.x0);
      const home = new Map(mine.map(b => [b.id, frameBox.find(fb => fb.id !== b.id && inside((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, fb))]));
      const settled: Box[] = [...fixed];
      bad = [];
      for (const b0 of mine) {
        const b = { ...b0 };
        for (let k = 0; k < 24; k++) {
          const hit = settled.find(o => hits(b, o, TOL * h));
          if (!hit) break;
          const d = hit.y1 + GAP * h - b.y0;
          b.y0 += d; b.y1 += d;
        }
        if (b.y0 !== b0.y0) trial.set(b.id, (b.y0 - b0.y0) / h);
        settled.push(b);
        const o = byId.get(b.id);
        if (o?.type === "text" || o?.type === "KineticText") hold.set(b.id, (b.y1 - b.y0) / h * 1.06);
        const card = home.get(b.id);
        if ((!f.pans && (b.y1 > h * (1 - EDGE) || b.x0 < -EDGE * h || b.x1 > w + EDGE * h)) || (card && b.y1 > card.y1 + TOL * h))
          bad.push({ beat: f.beat, id: b.id, kind: "out-of-frame", message: `${label(byId.get(b.id))} does not fit its slot; shorten it or use fewer items` });
        const still = settled.find(o => o !== b && hits(b, o, TOL * h));
        if (still) bad.push({ beat: f.beat, id: b.id, other: still.id, kind: "overlap", message: `${label(byId.get(b.id))} overlaps ${label(byId.get(still.id))}; shorten the text so it fits its slot` });
      }
      if (!bad.length) break;
      // no room: shrink every fresh text one step (type floor) and every equation (MATH_FLOOR), then lay out again
      let shrunk = false;
      for (const o of fresh) {
        const floor = o.type === "Math" ? MATH_FLOOR : o.type === "text" || o.type === "KineticText" ? TYPE.caption : 0;
        if (!floor) continue;
        const cur = o.type === "Math" ? size.get(o.id) ?? o.size ?? .06 : textSize(o), next = Math.max(floor, cur * .9);
        if (next < cur - 1e-6) { size.set(o.id, next); shrunk = true; }
      }
      if (!shrunk) break;
    }
    for (const [id, d] of trial) dy.set(id, (dy.get(id) ?? 0) + d);
    issues.push(...bad);
    for (const o of fresh) done.add(o.id);
  }
  return { dy, size, tex: texs, hold, issues };
}
