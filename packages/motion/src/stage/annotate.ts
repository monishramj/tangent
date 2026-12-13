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
  const occupied = [...pts.values()].filter(p => !p.container).map(p => ({p, box:bounds(p)}));
  const inside = (x:number,y:number) => x>=pad && y>=pad && x<=w-pad && y<=h-pad;
  // Clip the pointer against each unrelated text/shape rectangle. A clear
  // label box alone is insufficient if its leader crosses another answer.
  const clear = (p:Pt,x:number,y:number) => {
    const crosses = (b:Box) => {
      let start=0, end=1;
      for (const [origin,delta,center,r] of [[p.x,x-p.x,b.x,b.w/2+3],[p.y,y-p.y,b.y,b.h/2+3]]) {
        if (!delta) { if (Math.abs(origin-center)>r) return false; continue; }
        const a=(center-r-origin)/delta, z=(center+r-origin)/delta;
        start=Math.max(start,Math.min(a,z)); end=Math.min(end,Math.max(a,z));
        if (end<start) return false;
      }
      return true;
    };
    return !occupied.some(o=>o.p!==p && crosses(o.box)) && !labels.some(crosses);
  };
  const labels: Box[] = [];
  const pad = Math.max(4, .012 * h);
  for (const a of anns) {
    const p = pts.get(ptKey(a.target));
    if (!p || p.x < 0 || p.y < 0 || p.x > w || p.y > h) continue; // a missing slot must never point at a different value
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
        !overlaps(bounds(p), b) && !labels.some(l => overlaps(l, b)) && !occupied.some(o => overlaps(o.box, b)) && clear(p,b.x,b.y));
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
      // Start at the actual edge, including long lines of code and thin bars.
      const dx = x < w/2 ? 1 : -1, dy = y < h/2 ? 1 : -1;
      const directions = [[dx,0],[-dx,0],[0,dy],[0,-dy],[dx,dy],[-dx,dy],[dx,-dy],[-dx,-dy]];
      for (const length of [.14*h,.08*h]) {
        const dir = directions.find(([a,b]) => {
          const tx=x+a*(rx+pad+length), ty=y+b*(ry+pad+length);
          return inside(tx,ty) && clear(p,tx,ty);
        });
        if (!dir) continue;
        const [a,b]=dir, x2=x+a*(rx+pad), y2=y+b*(ry+pad);
        out.push({k:"arrow", x1:x2+a*length,y1:y2+b*length,x2,y2});
        break;
      }
    }
  }
  return out;
}
