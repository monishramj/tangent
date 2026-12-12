// Retained cutouts, drawn once in a 1440 x 810 view box. The audio clock only
// moves the pieces and switches the last value. No ticker or frame textures.
import { Container, Graphics, Text } from "pixi.js";
import { averages, decimal } from "../dsl/averages";
import type { SceneObject } from "../dsl/schema";
import { ease, staggerProgress } from "./motion";
import { FONT, PAPER } from "./paper";
import type { ObjState } from "./scene";
import { fitText } from "./visuals";

const { white, ink, accent, muted, shade } = PAPER;
const edge = { color: ink, width: 5, join: "round", cap: "round" } as const;
const line = { ...edge, width: 3 };

function label(parent: Container, text: string, x: number, y: number, size: number, width: number, color = ink, display = true) {
  const t = new Text({ text, style: { fontFamily: FONT, fontWeight: display ? "bold" : "normal", fill: color } });
  t.anchor.set(.5);
  t.position.set(x, y);
  fitText(t, text, width, size * 1.21, size);
  parent.addChild(t);
  return t;
}

function cutout(n: number, bags: boolean, middle: boolean, changed: boolean) {
  const piece = new Container(), g = new Graphics();
  piece.addChild(g);
  const face = changed ? accent : middle ? muted : white;
  for (let j = 0; j < 8; j++) g.moveTo(-73 + 19 * j, 91).lineTo(-38 + 19 * j, 106);
  g.stroke({ ...line, color: white, alpha: .82 });
  if (!bags) {
    g.roundRect(-89, -107, 186, 207, 14).fill(shade).stroke(edge);
    g.roundRect(-96, -116, 186, 207, 14).fill(face).stroke(edge);
    g.moveTo(-77, -81).lineTo(70, -81).moveTo(-77, 56).lineTo(70, 56).stroke(line);
    label(piece, String(n), -3, -14, 86, 159);
  } else {
    g.poly([-81, -69, 89, -70, 101, 98, -82, 102]).fill(ink).stroke(edge);
    g.poly([63, -74, 88, -65, 98, 91, 67, 87]).fill(shade).stroke(edge);
    g.poly([-84, -75, 65, -74, 69, 93, -94, 94]).fill(face).stroke(edge);
    g.moveTo(87, -49).lineTo(89, 69).moveTo(70, 90).lineTo(87, 70).lineTo(97, 91).stroke(line);
    for (const [color, width] of [[ink, 12], [muted, 5]] as const)
      g.moveTo(-45, -66).bezierCurveTo(-52, -146, 29, -146, 22, -66).stroke({ ...edge, width, color });
    g.rect(-67, -59, 110, 71).fill(white).stroke(line);
    label(piece, String(n), -12, -22, 61, 101);
    g.circle(-35, 41, 6).circle(11, 41, 6).fill(ink);
    if (changed) {
      g.circle(-12, 63, 8).fill(ink);
      g.moveTo(-46, 29).lineTo(-31, 23).moveTo(18, 30).lineTo(3, 24).stroke(line);
    } else g.moveTo(-30, 58).quadraticCurveTo(-12, 78, 6, 58).stroke(edge);
  }
  return piece;
}

function land(node: Container, k: number, x: number, y: number, tilt = 0) {
  node.visible = k > 0;
  node.alpha = Math.min(1, k * 1.6);
  node.position.set(x, y + 67 * (1 - k));
  node.rotation = tilt + (1 - k) * -.18;
  node.scale.set(.78 + .22 * k);
}

export function buildAverages(o: Extract<SceneObject, { type: "averages" }>) {
  const node = new Container(), board = new Container();
  node.addChild(board);
  board.position.set(-720, -405);
  const before = averages(o, 0), after = averages(o, 3);
  const n = before.sorted.length, size = Math.min(1, 1220 / n / 210);
  const slots = before.sorted.map((value, i) => {
    const middle = Math.abs(i - (n - 1) / 2) <= .5;
    const cell = new Container(), piece = cutout(value, o.motif === "bags", middle, false);
    const replacement = after.delta && i === n - 1 ? cutout(after.sorted[i], o.motif === "bags", false, true) : undefined;
    cell.addChild(piece);
    if (replacement) cell.addChild(replacement);
    board.addChild(cell);
    return { cell, piece, replacement, middle };
  });
  const rule = new Graphics();
  for (let i = 0; i < 48; i++) rule.rect(i * 30, 556 + (i % 2) * 19, 30, 19);
  board.addChild(rule.fill(white));
  const pointer = new Container(), med = new Container(), mean = new Container();
  board.addChild(pointer, med, mean);
  pointer.addChild(new Graphics().roundRect(-91, -27, 182, 54, 27).fill(muted)
    .poly([-14, 22, 0, 46, 10, 22]).fill(muted));
  label(pointer, "Middle", 0, 1, 34, 150);
  label(med, "Median", -86, 0, 49, 178, muted, false);
  label(med, String(before.median), 111, 0, 99, 183, white);
  label(mean, "Mean", -100, 0, 49, 153, accent, false);
  const original = label(mean, decimal(before.mean), 81, 0, 99, 200, white);
  const updated = label(mean, decimal(after.mean), 81, 0, 99, 200, white);
  const burst = new Container(), note = new Container();
  board.addChild(burst, note);
  if (after.delta) {
    const points = Array.from({ length: 36 }, (_, i) => {
      const a = i * Math.PI / 18, r = i % 2 ? .84 : 1;
      return [Math.cos(a) * 145 * r, Math.sin(a) * 90 * r];
    }).flat();
    burst.addChild(new Graphics().poly(points).fill(accent).stroke(edge));
    label(burst, "+" + after.delta, 0, 1, 64, 201);
    note.addChild(new Graphics().roundRect(-142, -49, 284, 98, 12).fill(accent).stroke(edge));
    const diff = decimal(after.delta / n);
    label(note, after.delta + " ÷ " + n + (diff.startsWith("≈") ? " " : " = ") + diff, 0, 0, 39, 248);
  }
  return { node, draw(s: ObjState, w: number, h: number, point: (id: string, x: number, y: number, r: number) => void) {
    const step = Number(s.snap), reveal = s.reveal ?? 1;
    const phase = (i: number) => step === i ? s.snapP ?? 1 : Number(step > i);
    const changed = phase(3);
    node.scale.set(s.scale * w / 1440, s.scale * h / 810);
    slots.forEach(({ cell, piece, replacement, middle }, i) => {
      const k = ease(staggerProgress(reveal, i, n, .085), "outExpo");
      const lift = middle ? 12 * phase(1) : 0;
      const x = 720 + (i - (n - 1) / 2) * Math.min(363, 1350 / n);
      land(cell, k, x, 395 - lift, [-.073, .044, -.036, .068, -.052][i % 5]);
      cell.scale.set(cell.scale.x * size);
      if (replacement) {
        piece.visible = changed === 0;
        replacement.visible = changed > 0;
        if (changed > 0) {
          cell.y -= 52 * (1 - changed);
          cell.rotation += .25 * (1 - changed);
        }
      }
      if (cell.visible) point(o.id + ".slot[" + i + "]", node.x + (cell.x - 720) * node.scale.x,
        node.y + (cell.y - 405) * node.scale.y, 100 * size * node.scale.y);
    });
    rule.alpha = Math.min(1, reveal * 3);
    land(pointer, phase(1), 720, 198, -.066);
    land(med, phase(1), 250, 685);
    land(mean, phase(2), 776, 685);
    original.visible = changed === 0;
    updated.visible = changed > 0;
    updated.y = (1 - changed) * -35;
    land(burst, changed, 1225, 123, .12);
    land(note, phase(4), 1196, 684, -.096);
    return [w * .47, h * .28] as [number, number];
  } };
}
