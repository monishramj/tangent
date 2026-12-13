import { expect, it } from "vitest";
import { annotationShapes } from "./annotate";

const pts = new Map([["h", { x: 400, y: 300, r: 50 }], ["h.slot[1]", { x: 450, y: 320, r: 20 }]]);
const W = 800, H = 600;

it("maps each kind to a shape at the target's laid-out position", () => {
  const s = annotationShapes([
    { kind: "circle", target: "h.slot[1]" },
    { kind: "highlight", target: "h" },
    { kind: "arrow-to", target: "h" },
    { kind: "label", target: "h", text: "swap" },
  ], pts, W, H);
  expect(s.map((x) => x.k)).toEqual(["circle", "rect", "arrow", "text"]);
  expect(s[0]).toMatchObject({ x: 450, y: 320 });
  expect(s[0].k === "circle" && s[0].r).toBeGreaterThan(20);
  const a = s[2];
  if (a.k !== "arrow") throw 0;
  expect(Math.hypot(a.x2 - 400, a.y2 - 300)).toBeLessThanOrEqual(50 * 1.2); // ends at the target, not on its centre
  expect(a.x1).toBeLessThanOrEqual(W);
  expect(a.y1).toBeLessThanOrEqual(H);
  expect(s[3]).toMatchObject({ text: "swap", x: 400 });
});

it("skips targets with no laid-out position", () => {
  expect(annotationShapes([{ kind: "circle", target: "gone" }], pts, W, H)).toEqual([]);
});

it("curves links away from cells, drops missing slots and separates nearby notes", () => {
  const shapes = annotationShapes([
    { kind: "link", target: "h.slot[0]", to: "h.slot[1]" },
    { kind: "label", target: "h.slot[1]", text: "Larger child" },
    { kind: "label", target: "h.slot[0]", text: "Parent" },
    { kind: "circle", target: "h.slot[2]" },
  ], new Map([["h.slot[0]", { x: 40, y: 200, r: 30 }], ["h.slot[1]", { x: 110, y: 200, r: 30 }]]), W, H);
  expect(shapes).toHaveLength(3);
  expect(shapes[0]).toHaveProperty("bend");
  const notes = shapes.filter(s => s.k === "text");
  expect(notes.every(s => s.x >= s.w / 2 && s.y >= s.h / 2)).toBe(true);
  expect(Math.abs(notes[0].y - notes[1].y)).toBeGreaterThan(notes[0].h);
});

it("uses space inside a plot without covering the value or the plot title", () => {
  const shapes = annotationShapes([{ kind: "label", target: "c.slot[0]", text: "Warmer" }], new Map([
    ["c", { x: 400, y: 300, r: 450, container: true }],
    ["c.slot[0]", { x: 400, y: 300, r: 16 }],
    ["c.value0", { x: 400, y: 255, r: 22 }],
    ["title", { x: 400, y: 65, r: 36 }],
  ]), W, H);
  expect(shapes).toHaveLength(1);
  expect(shapes[0]).toMatchObject({ k: "text", text: "Warmer", y: 300 });
});

it("aims at the edge of a code line and routes away from an occupied side",()=>{
  const points=new Map([["code.slot[1]",{x:250,y:210,r:10,rx:130,ry:10}],["value",{x:410,y:210,r:20}]]);
  const [arrow]=annotationShapes([{kind:"arrow-to",target:"code.slot[1]"}],points,800,450);
  if(arrow.k!=="arrow") throw Error("expected arrow");
  expect(arrow.x2).toBeLessThan(120);
  expect(arrow.y2).toBe(210);
  expect(arrow.x1).toBeLessThan(arrow.x2);
});
