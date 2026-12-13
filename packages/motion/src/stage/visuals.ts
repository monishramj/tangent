// Retained Pixi nodes: fitting happens on resize, animation changes only drawing and transforms.
import { Assets, CanvasTextMetrics, Container, Graphics, Sprite, Text, TextStyle, Texture } from "pixi.js";
import { codeLines } from "./codeLines";
import type { SceneObject } from "../dsl/schema";
import type { ObjState } from "./scene";
import { fitLabel } from "./layout";
import { ease, RADIUS, STROKE, staggerProgress, strokeW, type Point } from "./motion";
import { chartLabelProgress, chartProgress, chartScale } from "./chart";
import { cutPaper, leaderTick, rectLoop } from "./look";

import { FONT, PAPER, sheets } from "./paper";
export const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';
export function fitText(t: Text, text: string, width: number, height: number, size: number) {
  const style = new TextStyle({ fontFamily: t.style.fontFamily, fontWeight: t.style.fontWeight, fontSize: size });
  const fit = fitLabel(text, size, Math.max(.01, width), Math.max(.01, height), (s, n) => {
    style.fontSize = n;
    return CanvasTextMetrics.measureText(s, style).width;
  });
  t.text = fit.text; t.style.fontSize = fit.size; t.style.lineHeight = fit.size * 1.15;
}
/** Partial polyline without allocating intermediate points each frame. */
export function strokePath(g: Graphics, pts: Point[], p: number, color: string | number, width = 3, alpha = 1, round = false) {
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i][0] - pts[i-1][0], pts[i][1] - pts[i-1][1]);
  let left = length * Math.max(0, Math.min(1, p));
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length && left > 0; i++) {
    const a = pts[i-1], b = pts[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const k = len ? Math.min(1, left / len) : 1;
    g.lineTo(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k); left -= len;
  }
  g.stroke(round ? { color, width, alpha, cap: "round", join: "round" } : { color, width, alpha });
}
/** Explicit width/height (stage fractions) apply only to objects with numeric x and y; otherwise the auto layout's default px size holds. */
export function box(o: Record<string, unknown>, w: number, h: number, dw: number, dh: number): [number, number] {
  const on = typeof o.x === "number" && typeof o.y === "number";
  return [on && typeof o.width === "number" ? o.width * w : dw, on && typeof o.height === "number" ? o.height * h : dh];
}
export const fmtNum = (v: number) => String(Math.round(v * 100) / 100);
export type Visual = Extract<SceneObject, { type: "flow" | "table" | "code" | "figure" | "bits" | "stack" | "chart" }>;
type Cell = { cw?: number; ch?: number } | undefined;
export type ChartPoint = (id: string, x: number, y: number, r: number, rx?: number, ry?: number) => void;
export function buildVisual(o: Visual, fg: string, refresh: () => void, cellOf: () => Cell = () => undefined) {
  const node = new Container();
  const ink = new Graphics(); node.addChild(ink);
  let lastW = 0, lastH = 0;
  const label = (text: string, mono = false) => {
    const t = new Text({ text, style: { fill: fg, fontFamily: mono ? MONO : FONT, fontSize: 28 } });
    t.anchor.set(.5); node.addChild(t); return t;
  };
  const childProgress = (s: ObjState, i: number, count: number) =>
    s.style === "stagger" || s.style === "draw" ? staggerProgress(s.reveal ?? 1, i, count, s.gap) : s.reveal ?? 1;
  if (o.type === "figure") {
    const image = new Sprite(Texture.EMPTY), mask = new Graphics(), frame = new Graphics();
    image.anchor.set(.5); node.addChild(image, mask, frame); image.mask = mask;
    let ready = false;
    // Asset failures leave a visible frame and source label, rather than an unhandled rejection.
    const fallback = label("Loading figure…");
    Assets.load<Texture>(o.src).then(texture => {
      if (node.destroyed) return;
      image.texture = texture; ready = true; fallback.visible = false; refresh();
    }).catch(() => { if (!node.destroyed) { fallback.text = "Figure unavailable"; refresh(); } });
    return { node, draw(s: ObjState, w: number, h: number) {
      const [bw, bh] = box(o, w, h, w * .72, h * .48);
      mask.clear().roundRect(-bw/2, -bh/2, bw, bh, h * RADIUS).fill(0xffffff);
      frame.clear().roundRect(-bw/2, -bh/2, bw, bh, h * RADIUS).stroke({ color: fg, width: strokeW(h), alpha: .6, join: "round" });
      if (!ready) return;
      const [x, y, right, bottom] = s.focus ?? [0, 0, 1, 1];
      const scale = Math.min(bw / ((right - x) * image.texture.width), bh / ((bottom - y) * image.texture.height));
      image.scale.set(scale);
      image.position.set((.5 - (x + right)/2) * image.texture.width * scale, (.5 - (y + bottom)/2) * image.texture.height * scale);
    } };
  }
  if (o.type === "flow") {
    const cells = o.nodes.map(n => ({ def: n, g: new Graphics(), t: label(n.label), x: 0, y: 0 }));
    cells.forEach(c => node.addChildAt(c.g, 1));
    const byId = new Map(cells.map(c => [c.def.id, c]));
    const edgeLabels = o.edges.map(e => label(e.label ?? ""));
    return { node, draw(s: ObjState, w: number, h: number) {
      const [fw, fh] = box(o, w, h, w * .8, h * .5);
      const bw = Math.min(fw / cells.length * .75, h * .2), bh = h * .13;
      const resize = w !== lastW || h !== lastH;
      cells.forEach((c, i) => {
        c.x = c.def.x === undefined ? (i - (cells.length-1)/2) * fw / cells.length : (c.def.x - .5) * fw;
        c.y = c.def.y === undefined ? 0 : (c.def.y - .5) * fh;
        const p = childProgress(s, Math.min(cells.length + o.edges.length - 1, i * 2), cells.length + o.edges.length);
        const k = ease(p, "outExpo");
        if (resize) { c.g.clear(); cutPaper(c.g, rectLoop(bw, bh, h * RADIUS), h, sheets[i % sheets.length]); }
        c.g.position.set(c.x, c.y + bh * .5 * (1 - k));
        c.t.position.copyFrom(c.g.position); c.t.alpha = c.g.alpha = Math.min(1, k * 1.5);
        c.t.style.fill = PAPER.ink;
        if (resize) fitText(c.t, c.def.label, bw * .84, bh * .75, h * .035);
      });
      ink.clear();
      o.edges.forEach((e, i) => {
        const a = byId.get(e.from)!, b = byId.get(e.to)!;
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
        const trim = Math.min(bw / 2 / Math.max(.001, Math.abs(dx / len)), bh / 2 / Math.max(.001, Math.abs(dy / len)), len / 2);
        const x1 = a.x + dx/len * trim, y1 = a.y + dy/len * trim, x2 = b.x - dx/len * trim, y2 = b.y - dy/len * trim;
        const p = childProgress(s, Math.min(cells.length + o.edges.length - 1, i * 2 + 1), cells.length + o.edges.length);
        const x = x1 + (x2-x1)*p, y = y1 + (y2-y1)*p, angle = Math.atan2(dy, dx);
        ink.moveTo(x1, y1).lineTo(x, y).stroke({ color: fg, width: strokeW(h), alpha: .85, cap: "round" });
        if (p > 0) ink.moveTo(x - 10*Math.cos(angle-.5), y - 10*Math.sin(angle-.5)).lineTo(x,y).lineTo(x - 10*Math.cos(angle+.5), y - 10*Math.sin(angle+.5)).stroke({ color: fg, width: strokeW(h), alpha: p, cap: "round", join: "round" });
        // edge label on a short leader tick, pointing down at the edge's midpoint
        const mx = (x1+x2)/2, my = (y1+y2)/2, lift = h * .075;
        edgeLabels[i].position.set(mx, my - lift); edgeLabels[i].alpha = p;
        if (e.label) leaderTick(ink, [mx, my - lift + h * .025], [mx, my - h * .008], h, fg, p);
        if (resize) fitText(edgeLabels[i], e.label ?? "", Math.max(h * .2, len - 2*trim), h * .05, h * .032);
      });
      lastW = w; lastH = h;
    } };
  }
  if (o.type === "chart") {
    const n = o.values.length, line = o.kind === "line";
    const vals = o.values.map(value => label(String(value))), cats = o.labels.map(l => label(l));
    const zero = label("0");
    vals.forEach(t => { t.style.fontWeight = "bold"; });
    return { node, draw(s: ObjState, w: number, h: number, point?: ChartPoint) {
      const cell = cellOf();
      const bw = Math.min((o.width ?? .7) * w, cell?.cw ? cell.cw * .95 : Infinity);
      const bh = Math.max(h * .1, Math.min((o.height ?? .45) * h, cell?.ch ? cell.ch - h * .2 : Infinity));
      const slot = bw / n, sw = strokeW(h), resize = w !== lastW || h !== lastH;
      const scale = chartScale(o.values, bh, o.max);
      const x = (i: number) => -bw / 2 + (i + .5) * slot;
      const base = scale.zero, barW = Math.min(slot * .57, h * .23);
      const values = o.values.map((_, i) => chartProgress(o, s, i));
      const latest = values.reduce((last, p, i) => p > 0 ? i : last, -1);
      const focus = s.col ?? (latest === n - 1 ? o.focusIndex : undefined) ?? (o.timed || line ? latest : -1);
      const strength = s.col === undefined ? 1 : s.hl;
      ink.clear();
      // Guides and category labels are fixed as the series grows.
      const intro = Math.min(1, (s.reveal ?? 1) * 3);
      for (const y of [-bh / 2, 0, bh / 2]) {
        if (Math.abs(y - base) < h * .03) continue;
        ink.moveTo(-bw / 2, y).lineTo(bw / 2, y).stroke({ color: fg, alpha: .12 * intro, width: sw * .55 });
      }
      if (resize) zero.style.fontSize = h * .033;
      zero.position.set(-bw / 2 - .033 * h, base);
      zero.alpha = intro * .72;
      ink.moveTo(-bw / 2, base).lineTo(-bw / 2 + bw * intro, base).stroke({ color: fg, alpha: .59, width: sw * .74 });
      if (line) {
        for (let i = 1; i < n; i++) {
          const p = values[i];
          if (!p) break;
          const a = scale.y(o.values[i - 1]), b = scale.y(o.values[i]);
          const endX = x(i - 1) + slot * p, endY = a + (b - a) * p;
          ink.moveTo(x(i - 1), a).lineTo(endX, endY).stroke({ color: PAPER.accent, width: sw * 1.6, cap: "round" });
          if (p < 1) ink.circle(endX, endY, sw * 2).fill(PAPER.white);
        }
      }
      o.values.forEach((v, i) => {
        const p = values[i], a = chartLabelProgress(o, i, p);
        const active = i === focus && strength > .1;
        const center = x(i), y = scale.y(v), tip = line ? y : base + (y - base) * p;
        const height = Math.abs(base - tip), r = Math.min(sw * 2, height / 2, barW / 2);
        if (resize) {
          fitText(vals[i], String(v), slot * .8, h * .061, h * .05);
          fitText(cats[i], o.labels[i], slot * .9, h * .08, h * .041);
        }
        if (line && a > 0 && (i === 0 || p >= 1)) {
          if (active) ink.circle(center, y, sw * 5.8).fill({ color: PAPER.accent, alpha: .28 * a * strength });
          ink.circle(center, y, sw * (active ? 3.2 : 2.6)).fill({ color: active ? PAPER.accent : fg, alpha: a })
            .stroke({ width: sw, color: PAPER.black, alpha: a });
        } else if (!line && p > 0) {
          const left = center - barW / 2, top = Math.min(base, tip);
          if (height > 0) {
            ink.roundRect(left + sw * 1.6, top, barW, height, r).fill(PAPER.shade);
            ink.roundRect(left, top, barW, height, r).fill(PAPER.white).stroke({ width: sw * .6, color: PAPER.ink });
            if (active) ink.roundRect(left, top, barW, height, r).fill({ color: PAPER.accent, alpha: strength });
          } else ink.moveTo(left, base).lineTo(left + barW, base).stroke({ width: sw * 1.3, color: PAPER.white });
        }
        // Keep each label on the same side of zero as its observation.
        const below = v < 0;
        const valueY = tip + (below ? 1 : -1) * h * (line ? .065 : .046);
        const color = active ? PAPER.accent : fg;
        vals[i].position.set(center, valueY); vals[i].alpha = a; vals[i].style.fill = color;
        if (line && a > 0) {
          const width = vals[i].width + sw * 4;
          ink.roundRect(center - width / 2, valueY - .03 * h, width, .06 * h, sw).fill({ color: PAPER.black, alpha: a * .95 });
        }
        cats[i].position.set(center, bh / 2 + h * .153);
        cats[i].alpha = intro * (active ? 1 : .8); cats[i].style.fill = color;
        if (point && s.opacity > .05) {
          // Reserve only the marks and type. The rest of the plot can hold a tutor note.
          const px = s.x * w + center * s.scale, py = s.y * h;
          point(`${o.id}.axis${i}`, px, py + cats[i].y * s.scale, 0, slot * .5 * s.scale, h * .04 * s.scale);
          if (a <= .05) return;
          point(`${o.id}.slot[${i}]`, px, py + (line ? y : valueY) * s.scale, h * (line ? .027 : .039) * s.scale);
          const bottom = line ? valueY : base;
          point(`${o.id}.value${i}`, px, py + (valueY + bottom) / 2 * s.scale, 0,
            Math.max(vals[i].width / 2, line ? 0 : barW / 2) * s.scale, (Math.abs(valueY - bottom) / 2 + .034 * h) * s.scale);
        }
      });
      lastW = w; lastH = h;
      return [bw / 2, bh / 2 + h * .15] as [number, number];
    } };
  }
  // Tables, code, bits and stack share bounded cells, with one retained label per cell.
  const rows = o.type === "table" ? [o.headers, ...o.rows]
    : o.type === "code" ? o.lines.map(line => [line])
    : o.type === "bits" ? [[...o.bits]]
    : o.frames.map(f => [`${f.label}${f.items.length ? "\n" + f.items.join("\n") : ""}`]);
  const cells = rows.flatMap((row, r) => row.map((text, col) => ({ text, r, col, t: label(text, o.type === "code" || o.type === "bits"), fitted: text })));
  const bitLabel = o.type === "bits" && o.label ? label(o.label) : null;
  return { node, draw(s: ObjState, w: number, h: number, point?: ChartPoint) {
    const [bw, bh] = box(o, w, h, o.type === "stack" ? w * .4 : w * .78, Math.min(h * .48, rows.length * h * (o.type === "stack" ? .15 : .075)));
    const rh = bh / rows.length, cw = bw / rows[0].length;
    const resize = w !== lastW || h !== lastH;
    ink.clear();
    const range = s.range;
    const hr = s.row ?? (o.type === "table" ? o.highlightRow : undefined), hc = s.col ?? (o.type === "table" ? o.highlightCol : undefined);
    const visible = o.type === "code" ? codeLines(o.lines,s.reveal) : [];
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i], x = -bw/2 + (cell.col+.5)*cw, y = -bh/2 + (cell.r+.5)*rh;
      const p = ease(childProgress(s, i, cells.length), "outExpo");
      const active = o.type === "table" ? cell.r === 0 || (hr !== undefined && cell.r === hr+1) || hc === cell.col
        : o.type === "code" && range ? cell.r >= range[0] && cell.r <= range[1] : false;
      if (o.type === "code") { // one editor-like panel: left-aligned lines, indentation kept, highlight bars only
        if (i === 0) ink.roundRect(-bw/2, -bh/2, bw, bh, h * RADIUS).fill({ color: fg, alpha: .04 }).stroke({ color: fg, width: strokeW(h), alpha: .55, join: "round" });
        if (active) ink.roundRect(-bw/2 + 4, y-rh/2, bw - 8, rh, 4).fill({ color: PAPER.accent, alpha: .24 });
        cell.t.anchor.set(0, .5);
        cell.t.position.set(-bw/2 + Math.min(28, bw * .045), y);
        if (resize) {
          let size = Math.min(h * .042, rh * .6);
          const style = new TextStyle({ fontFamily: MONO, fontSize: size });
          while (size > 8 && CanvasTextMetrics.measureText(cell.text, style).width > bw * .92) style.fontSize = size *= .92;
          cell.t.style.fontSize = size; cell.t.style.whiteSpace = "pre"; cell.fitted = cell.text;
        }
      } else {
        const header = o.type === "table" && cell.r === 0;
        const fill = header ? PAPER.white : active ? PAPER.accent : PAPER.muted;
        ink.rect(x-cw/2, y-rh/2, cw, rh).fill({ color: fill, alpha: p * (active ? 1 : .07) })
          .stroke({ color: active ? PAPER.ink : fg, width: Math.max(1, h * STROKE.hair), alpha: .45 * p });
        cell.t.position.set(x, y + (1-p)*10); cell.t.alpha = p;
        cell.t.style.fill = active ? PAPER.ink : fg;
        if (header) cell.t.style.fontWeight = "bold";
        if (resize) {
          fitText(cell.t, cell.text, cw * .88, rh * .8, h * (o.type === "bits" ? .04 : .038));
          cell.fitted = cell.t.text;
        }
      }
      if (o.type === "code") {
        const text = visible[i];
        if (cell.t.text !== text) cell.t.text = text;
        cell.t.alpha = 1;
        if (point && text.trim()) {
          const charWidth = cell.t.width / text.length;
          const indent = charWidth * (text.length - text.trimStart().length);
          const width = charWidth * text.trim().length;
          const cx = cell.t.x + indent + width/2;
          point(o.id+".slot["+i+"]", s.x*w + cx*s.scale, s.y*h + y*s.scale,
            rh*.34*s.scale, width*.5*s.scale, rh*.34*s.scale);
        }
      }
    }
    if (o.type === "bits" && o.groups) {
      let col = 0;
      for (const group of o.groups.slice(0,-1)) {
        col += group;
        const x = -bw/2 + col*cw;
        ink.moveTo(x, -bh/2-7).lineTo(x, bh/2+7).stroke({ color: fg, width: strokeW(h), alpha: s.reveal ?? 1, cap: "round" });
      }
    }
    if (bitLabel) { bitLabel.position.set(0, -bh/2 - h*.045); if (resize) fitText(bitLabel, o.type === "bits" ? o.label! : "", bw, h*.05, h*.03); }
    lastW = w; lastH = h;
    return [bw/2,bh/2] as [number,number];
  } };
}
