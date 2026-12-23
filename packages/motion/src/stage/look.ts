// The house look: tonal depth on black. A grey ramp, light from the top-left, hard flat shadows, a soft backdrop and a
// film-grain + vignette overlay. Textures are pre-rendered once (canvas 2D) and reused: nothing here costs per frame.
import { Color, type ColorSource, FillGradient, type Graphics, Texture } from "pixi.js";
import { roundPoly, startAtTop, symmetricTrace } from "./geometry";
import { STROKE, window01, type Point } from "./motion";

/** Grey ramp (bg -> white). Text stays white; greys are for surfaces only. */
export const TONE = { bg: "#060606", low: "#161616", mid: "#242424", high: "#3a3a3a", dim: "#8a8a8a", ink: "#ffffff" };
/** Light direction (unit, pointing from the light toward the scene): from above, a little left. */
export const LIGHT: Point = [.25, .97];
/** Drop-shadow depth (fraction of stage height): a soft shadow falling straight down, built from three stacked layers. */
export const SHADOW = .016;
/** Surfaces: a vertical sheen (fg alpha at the top -> bottom), the shadow strength, and rim alphas. The outline is drawn
 * with the pen at `pen`, then relaxes to a quiet `edge` once the fill lands; the lit top edge stays a little brighter. */
export const BODY = { top: .17, bottom: .085, shadow: .5, pen: .9, edge: .1, lit: .3 };
/** Rim alpha: pen-bright while drawing, relaxing to `rest` as the surface settles (s 0 -> 1); a highlight pulls it to 1. */
export const rimAlpha = (settle: number, hl: number, rest: number) => { const a = BODY.pen + (rest - BODY.pen) * settle; return a + (1 - a) * hl; };

const sheens = new Map<string, FillGradient | null>();
/** The surface fill: lighter at the top, like light from above. Cached per colour; null where gradients can't be built. */
export function sheen(fg: ColorSource, top = BODY.top, bottom = BODY.bottom): FillGradient | null {
  const k = `${String(fg)}|${top}|${bottom}`;
  if (!sheens.has(k)) {
    let g: FillGradient | null = null;
    try { // gradients render through a 2D canvas: none (tests, headless) means the flat fallback
      if (!document.createElement("canvas").getContext("2d")) throw new Error("no 2d canvas");
      g = new FillGradient({ type: "linear", start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, textureSpace: "local",
        colorStops: [{ offset: 0, color: new Color(fg).setAlpha(top).toHexa() }, { offset: 1, color: new Color(fg).setAlpha(bottom).toHexa() }] });
    } catch { g = null; }
    sheens.set(k, g);
  }
  return sheens.get(k)!;
}
/** Fill a flat polygon with the surface: opaque backing, then the sheen (or a flat fg wash where gradients are missing). */
export function surface(g: Graphics, flat: number[], fg: ColorSource, bg: ColorSource, a: number, hl = 0, face?: number) {
  g.poly(flat).fill({ color: bg, alpha: a });
  const sh = face === undefined && hl === 0 ? sheen(fg) : null;
  if (sh) g.poly(flat).fill({ fill: sh, alpha: a });
  else g.poly(flat).fill({ color: fg, alpha: ((face ?? (BODY.top + BODY.bottom) / 2) + (1 - (face ?? .12)) * .92 * hl) * a });
}
/** Soft drop shadow under a flat polygon: three stacked offsets, densest close to the body. */
export function softShadow(g: Graphics, flat: number[], h: number, a: number) {
  for (const [k, s] of [[1, .3], [.6, .35], [.3, .45]] as const) {
    const dy = h * SHADOW * k;
    g.poly(flat.map((v, i) => i % 2 ? v + dy : v)).fill({ color: 0x000000, alpha: BODY.shadow * s * a });
  }
}

/** Runs of consecutive segments on the lit side of a shape centred on 0,0 with half-size (a, b): the top edge (segments
 * facing the light and closer to horizontal than vertical), so side edges stay evenly quiet. */
export function litRuns(pts: Point[], a: number, b: number): Point[][] {
  const runs: Point[][] = [];
  let cur: Point[] = [];
  for (let i = 1; i < pts.length; i++) {
    const mx = (pts[i][0] + pts[i - 1][0]) / 2, my = (pts[i][1] + pts[i - 1][1]) / 2;
    const dx = Math.abs(pts[i][0] - pts[i - 1][0]), dy = Math.abs(pts[i][1] - pts[i - 1][1]);
    if (mx / (a || 1) * LIGHT[0] + my / (b || 1) * LIGHT[1] < -.02 && dy <= dx) { if (!cur.length) cur.push(pts[i - 1]); cur.push(pts[i]); }
    else if (cur.length) { runs.push(cur); cur = []; }
  }
  if (cur.length) runs.push(cur);
  return runs;
}

/** Closed outline (starting top-centre, so it traces symmetrically) of a w×h rounded rect centred on 0,0. */
export const rectLoop = (w: number, h: number, r: number) => startAtTop(roundPoly([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], r));
/** Closed outline of a circle of radius r centred on 0,0, starting at the top. */
export const circleLoop = (r: number): Point[] => Array.from({ length: 33 }, (_, i) => { const a = -Math.PI / 2 + i / 32 * 2 * Math.PI; return [Math.cos(a) * r, Math.sin(a) * r]; });

/** A body (cards, nodes, bubbles, cells, bars): a soft shadow, a sheen surface, a quiet rim with the lit top edge a touch
 * brighter. `loop` is a closed outline around 0,0, drawn at (x, y). p is the draw-on: the pen traces the outline bright,
 * the fill and shadow arrive in the last 30% and the rim relaxes, so a body is "drawn, then becomes solid".
 * hl blends toward the inverted key body (white fill, shadow kept, no rim). */
export function body(g: Graphics, loop: Point[], x: number, y: number, h: number, fg: ColorSource, bg: ColorSource,
  { p = 1, hl = 0, sw = h * STROKE.line, face, shadow = true, alpha = 1 }: { p?: number; hl?: number; sw?: number; face?: number; shadow?: boolean; alpha?: number } = {}) {
  if (p <= 0 || alpha <= 0) return;
  const at = (pts: Point[]) => pts.flatMap(([px, py]) => [px + x, py + y]);
  const settle = window01(p, .7, 1), fillA = settle * alpha;
  if (fillA > 0) {
    const flat = at(loop);
    if (shadow) softShadow(g, flat, h, fillA);
    surface(g, flat, fg, bg, fillA, hl, face);
  }
  const part = symmetricTrace(loop, p), line = { width: sw, color: fg, cap: "round", join: "round" } as const;
  if (part.length < 2 || hl >= 1) return;
  g.poly(at(part), false).stroke({ ...line, alpha: rimAlpha(settle, hl, BODY.edge) * alpha });
  let a = 0, b = 0; for (const [px, py] of loop) { a = Math.max(a, Math.abs(px)); b = Math.max(b, Math.abs(py)); }
  for (const run of litRuns(part, a, b)) g.poly(at(run), false).stroke({ ...line, cap: "butt", alpha: rimAlpha(settle, hl, BODY.lit) * alpha });
}

/** Leader tick (CrashCourse "pointed at"): a short, slightly bowed hair line from a label toward the thing it names,
 * drawn on with the label (p). Length is clamped to 3-5% of stage height along the from -> to direction. */
export function leaderTick(g: Graphics, from: Point, to: Point, h: number, fg: ColorSource, p = 1) {
  if (p <= 0) return;
  const dx = to[0] - from[0], dy = to[1] - from[1], len = Math.hypot(dx, dy) || 1, L = Math.min(h * .05, Math.max(h * .03, len)) * Math.min(1, p);
  const ux = dx / len, uy = dy / len, bow = L * .12;
  g.moveTo(from[0], from[1]).quadraticCurveTo(from[0] + ux * L / 2 - uy * bow, from[1] + uy * L / 2 + ux * bow, from[0] + ux * L, from[1] + uy * L)
    .stroke({ width: Math.max(1, h * STROKE.hair), color: fg, alpha: .7, cap: "round" });
}

const rand = (seed: number) => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
function canvas(w: number, h: number, paint: (x: CanvasRenderingContext2D) => void): Texture | null {
  try {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d");
    if (!x) return null;
    paint(x);
    return Texture.from(c);
  } catch { return null; } // no canvas (tests): the look degrades to flat black
}
let back: Texture | null | undefined, over: Texture | null | undefined;
/** Soft backdrop: a pool of light up-left, two large low-contrast forms and a ground plane, so frames have depth. */
export function backdropTexture() {
  return back ??= canvas(640, 360, x => {
    x.fillStyle = TONE.bg; x.fillRect(0, 0, 640, 360);
    const pool = x.createRadialGradient(250, 130, 10, 250, 130, 430);
    pool.addColorStop(0, "#1d1d1d"); pool.addColorStop(.55, "#0e0e0e"); pool.addColorStop(1, "#050505");
    x.fillStyle = pool; x.fillRect(0, 0, 640, 360);
    for (const [cx, cy, r, a] of [[520, 70, 190, .035], [90, 300, 230, .03]]) { // big blurred forms
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(1, "rgba(255,255,255,0)");
      x.fillStyle = g; x.fillRect(0, 0, 640, 360);
    }
    const ground = x.createLinearGradient(0, 215, 0, 360); // ground plane: light pooling low in the frame, no hard horizon
    ground.addColorStop(0, "rgba(255,255,255,0)"); ground.addColorStop(.55, "rgba(255,255,255,.04)"); ground.addColorStop(1, "rgba(255,255,255,.015)");
    x.fillStyle = ground; x.fillRect(0, 215, 640, 145);
  });
}
/** Film grain + vignette, drawn once (seeded noise: the same frame always looks the same). */
export function overlayTexture() {
  return over ??= canvas(960, 540, x => {
    const img = x.createImageData(960, 540), r = rand(7);
    for (let i = 0; i < img.data.length; i += 4) { const v = r(); img.data[i] = img.data[i + 1] = img.data[i + 2] = v < .5 ? 0 : 255; img.data[i + 3] = Math.abs(v - .5) * 26; }
    x.putImageData(img, 0, 0);
    const v = x.createRadialGradient(480, 270, 300, 480, 270, 640); // light vignette: the presenter stands near a corner
    v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,.3)");
    x.fillStyle = v; x.fillRect(0, 0, 960, 540);
  });
}
