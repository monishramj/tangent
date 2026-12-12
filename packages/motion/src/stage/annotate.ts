// Pure layout for tutor marks. All coordinates are in screen pixels after camera transforms.
import { parseTarget } from "../dsl/schema";
import type { Annotation } from "../annotations";

export type Pt = { x: number; y: number; r: number; rx?: number; ry?: number; container?: boolean };
export type Shape =
  | { k: "circle"; x: number; y: number; r: number; rx: number; ry: number }
  | { k: "rect"; x: number; y: number; w: number; h: number }
  | { k: "arrow"; x1: number; y1: number; x2: number; y2: number; bend?: [number, number] }
  | { k: "text"; x: number; y: number; text: string; w: number; h: number; target: Pt };

export const ptKey = (target: string) => {
  const t = parseTarget(target);
  if (!t) return target;
  return "slot" in t ? `${t.id}.slot[${t.slot}]` : "val" in t ? `${t.id}.val(${t.val})` : t.id;
};

type Box = { x: number; y: number; w: number; h: number };
const bounds = (p: Pt): Box => ({ x: p.x, y: p.y, w: (p.rx ?? p.r) * 2, h: (p.ry ?? p.r) * 2 });
const overlaps = (a: Box, b: Box) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 4 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + 4;
const clamp = (n: number, max: number, pad: number) => Math.max(pad, Math.min(max - pad, n));

export function annotationShapes(anns: Annotation[], pts: Map<string, Pt>, w: number, h: number): Shape[] {
  const out: Shape[] = [];
  const occupied = [...pts.values()].filter(p => !p.container).map(bounds);
  const labels: Box[] = [];
  const pad = Math.max(4, .012 * h);
  for (const a of anns) {
    const p = pts.get(ptKey(a.target));
    if (!p) continue; // a missing slot must never point at a different value
    const { x, y, r } = p;
    const rx = p.rx ?? r, ry = p.ry ?? r;
    if (a.kind === "circle") out.push({ k: "circle", x, y, r: r + pad, rx: rx + pad, ry: ry + pad });
    else if (a.kind === "highlight") out.push({ k: "rect", x: x - rx - pad, y: y - ry - pad, w: 2 * (rx + pad), h: 2 * (ry + pad) });
    else if (a.kind === "label") {
      const height = Math.max(22, h * .067), width = Math.min(w * .58, height * (.85 + a.text.length * .31));
      const candidates: Box[] = [];
      for (let lane = 0; lane < 5; lane++) for (const side of [-1, 1]) {
        const offset = height * (lane + 1.1);
        candidates.push({ x: clamp(x, w, width / 2 + pad), y: y + side * (ry + offset), w: width, h: height });
        candidates.push({ x: x + side * (rx + width / 2 + offset), y: clamp(y, h, height / 2 + pad), w: width, h: height });
      }
      const box = candidates.find(b => b.x - width / 2 >= pad && b.x + width / 2 <= w - pad &&
        b.y - height / 2 >= pad && b.y + height / 2 <= h - pad &&
        !overlaps(bounds(p), b) && !labels.some(l => overlaps(l, b)) && !occupied.some(o => overlaps(o, b)));
      if (!box) continue;
      labels.push(box);
      out.push({ k: "text", ...box, text: a.text, target: p });
    } else if (a.kind === "link") {
      const q = pts.get(ptKey(a.to));
      if (!q || q === p) continue;
      // Bow around adjacent array cells instead of drawing through the values.
      const horizontal = Math.abs(q.x - x) >= Math.abs(q.y - y);
      const sign = horizontal ? (y + q.y > h * .65 ? -1 : 1) : (x + q.x > w ? -1 : 1);
      const x1 = horizontal ? x : x + sign * (rx + pad);
      const y1 = horizontal ? y + sign * (ry + pad) : y;
      const x2 = horizontal ? q.x : q.x + sign * ((q.rx ?? q.r) + pad);
      const y2 = horizontal ? q.y + sign * ((q.ry ?? q.r) + pad) : q.y;
      const arc = sign * Math.min(.3 * h, .8 * Math.hypot(x2 - x1, y2 - y1));
      out.push({ k: "arrow", x1, y1, x2, y2, bend: [
        clamp((x1 + x2) / 2 + (horizontal ? 0 : arc), w, pad),
        clamp((y1 + y2) / 2 + (horizontal ? arc : 0), h, pad),
      ] });
    } else {
      const dx = x < w / 2 ? 1 : -1, dy = y < h / 2 ? 1 : -1;
      const x1 = clamp(x + dx * (rx + .14 * h), w, pad), y1 = clamp(y + dy * (ry + .14 * h), h, pad);
      const d = Math.hypot(x1 - x, y1 - y) || 1;
      out.push({ k: "arrow", x1, y1, x2: x + (x1 - x) * rx * 1.1 / d, y2: y + (y1 - y) * ry * 1.1 / d });
    }
  }
  return out;
}
