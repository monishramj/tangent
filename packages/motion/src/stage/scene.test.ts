import { describe, expect, it } from "vitest";
import { scene, timeline } from "./demo";
import { applyEventsAt, HL_FADE, MAX_VISIBLE, RETIRE_SEC } from "./scene";
import { Scene } from "../dsl/schema";

const at = (t: number) => applyEventsAt(scene, timeline, t);
const slots = (t: number) => at(t).objects.get("h")!.slots!;
const values = (t: number) => slots(t).map((s) => s.value);
const swapEvents = timeline.events.filter((e) => e.verb === "move" && e.target?.startsWith("h.slot"));

describe("applyEventsAt (heapify)", () => {
  it("is deterministic and seek-order independent", () => {
    const a = at(5);
    at(9); at(1);
    expect(at(5)).toEqual(a);
  });

  it("nothing visible before the first anchor", () => {
    const s = at(0.03);
    expect([...s.objects.values()].every((o) => !o.visible && o.opacity === 0)).toBe(true);
  });

  it("title slams in: scaled up mid-create, settles to 1, then fully opaque", () => {
    const start = 0.06;
    const mid = at(start + 0.1).objects.get("title")!;
    expect(mid.visible).toBe(true);
    expect(mid.scale).toBeGreaterThan(1.1);
    const done = at(start + 0.5).objects.get("title")!;
    expect(done).toMatchObject({ scale: 1, opacity: 1 });
  });

  it("array appears at 'fixes' with the initial values", () => {
    expect(at(0.5).objects.get("h")!.visible).toBe(false);
    expect(at(0.6).objects.get("h")!.visible).toBe(true);
    expect(values(0.6)).toEqual([3, 9, 7, 1, 4]);
  });

  it("slot 0 highlight pulses on 'broken', fades after", () => {
    expect(slots(1.45)[0].hl).toBe(1);
    expect(slots(1.45)[1].hl).toBe(0);
    const end = timeline.events.find((e) => e.verb === "highlight" && e.target === "h.slot[0]")!.end;
    expect(slots(end + HL_FADE / 2)[0].hl).toBeCloseTo(0.5, 5);
    expect(slots(end + HL_FADE + 0.01)[0].hl).toBe(0);
  });

  it("siftDown [3,9,7,1,4] swaps 3 and 9, then 3 and 4, landing values only when each move completes", () => {
    const first = swapEvents.find((e) => e.target === "h.slot[0]")!;
    const mid = (first.start + first.end) / 2;
    expect(values(mid)).toEqual([3, 9, 7, 1, 4]); // mid-move: values not yet landed
    expect(slots(mid)[0].to).toBe(1);
    expect(slots(mid)[0].p).toBeGreaterThan(0);
    expect(values(first.end + 1e-6)).toEqual([9, 3, 7, 1, 4]);
    expect(slots(first.end + 1e-6)[0].to).toBeUndefined();
    expect(values(timeline.totalSec)).toEqual([9, 4, 7, 1, 3]); // matches the script: "nine, four, seven, one, three"
  });

  it("reaction window carries the intent; ended by totalSec", () => {
    const r = timeline.events.find((e) => e.verb === "reaction")!;
    expect(at((r.start + r.end) / 2).reaction).toBe("satisfying click");
    expect(at(r.start - 0.01).reaction).toBeNull();
    expect(at(r.end + 0.01).reaction).toBeNull();
  });

  it("cut at beat 1 is a brief dip, then gone", () => {
    const tr = timeline.events.find((e) => e.verb === "transition")!;
    expect(at(tr.start + 0.01).transition).toMatchObject({ type: "cut" });
    expect(at(tr.start + 0.2).transition).toBeNull();
  });

  it("whip transition progresses 0..1 over its window", () => {
    const tl = { ...timeline, events: [{ start: 1, end: 1.3, verb: "transition" as const, args: { type: "whip" }, beat: 0 }] };
    const w = applyEventsAt(scene, tl, 1.15).transition!;
    expect(w.type).toBe("whip");
    expect(w.p).toBeCloseTo(0.5, 9);
    expect(applyEventsAt(scene, tl, 1.4).transition).toBeNull();
  });

  it("fade lowers opacity; move lerps position", () => {
    const tl = {
      ...timeline,
      events: [
        { start: 0, end: 0.4, verb: "create" as const, target: "title", args: {}, beat: 0 },
        { start: 1, end: 2, verb: "fade" as const, target: "title", args: { to: 0.2 }, beat: 0 },
        { start: 1, end: 2, verb: "move" as const, target: "title", args: { to: [0.1, 0.1] }, beat: 0 },
      ],
    };
    const mid = applyEventsAt(scene, tl, 1.5).objects.get("title")!;
    expect(mid.opacity).toBeLessThan(1);
    expect(mid.opacity).toBeGreaterThan(0.2);
    const end = applyEventsAt(scene, tl, 3).objects.get("title")!;
    expect(end).toMatchObject({ opacity: 0.2, x: 0.1, y: 0.1 });
  });
});

describe("pulse, pose and kinetic variants", () => {
  const sc = Scene.parse({ scene: "x", objects: [
    { id: "a", type: "arrow", from: [.1, .5], to: [.9, .5] },
    { id: "p", type: "person", pose: "stand" },
    { id: "k", type: "KineticText", text: "HI", variant: "punch" },
    { id: "w", type: "KineticText", text: "A B C", variant: "words" },
  ], beats: [] });
  const ev = (verb: string, target: string, start: number, args = {}) => ({ start, end: start + 1, verb: verb as "create", target, args, beat: 0 });
  const tl = { totalSec: 5, insertedSilences: [], events: [ev("create", "a", 0), ev("create", "p", 0), ev("create", "k", 0), ev("create", "w", 0), ev("pulse", "a", 1), ev("pose", "p", 2, { to: "wave" })] };
  const st = (t: number) => applyEventsAt(sc, tl, t).objects;

  it("pulse progress exists only while the event runs", () => {
    expect(st(.9).get("a")!.pulse).toBeUndefined();
    expect(st(1.5).get("a")!.pulse).toBeCloseTo(.5);
    expect(st(2.5).get("a")!.pulse).toBeUndefined();
  });
  it("pose blends from the previous pose and then holds", () => {
    expect(st(1.5).get("p")).toMatchObject({ pose: "stand", poseP: 1 });
    expect(st(2.5).get("p")).toMatchObject({ pose: "wave", poseFrom: "stand" });
    expect(st(2.5).get("p")!.poseP).toBeGreaterThan(0);
    expect(st(2.5).get("p")!.poseP).toBeLessThan(1);
    expect(st(4).get("p")).toMatchObject({ pose: "wave", poseP: 1 });
  });
  it("punch starts big and settles; words reveal linearly", () => {
    expect(st(.1).get("k")!.scale).toBeGreaterThan(1.1);
    expect(st(1).get("k")!.scale).toBe(1);
    expect(st(.5).get("w")!.reveal).toBeCloseTo(.5);
  });
});

describe("whip/push carry the cleared frame out", () => {
  const sc = Scene.parse({ scene: "t", objects: [{ id: "old", type: "text", text: "old" }, { id: "new", type: "text", text: "new" }], beats: [] });
  const ev = (verb: string, start: number, end: number, target?: string, args = {}) => ({ start, end, verb: verb as "create", target, args, beat: 0 });
  const tl = (type: string) => ({ totalSec: 5, insertedSilences: [], events: [
    ev("create", 0, .4, "old"), ev("transition", 1, 1.3, undefined, { type }), ev("fade", 1, 1.01, "old", { to: 0 }), ev("create", 1, 1.4, "new"),
  ] });
  const o = (type: string, t: number, id: string) => applyEventsAt(sc, tl(type), t).objects.get(id)!;
  it.each(["whip", "push"])("%s: old stays visible and leaves left while new arrives from the right; seek-stable", (type) => {
    expect(o(type, 1.15, "old").opacity).toBeGreaterThan(0);
    expect(o(type, 1.15, "old").x).toBeLessThan(.5);
    expect(o(type, 1.15, "new").x).toBeGreaterThan(.5);
    expect(o(type, 1.35, "old").opacity).toBe(0);
    expect(o(type, 1.35, "new").x).toBeCloseTo(.5);
    expect(o(type, 1.15, "old")).toEqual(o(type, 1.15, "old"));
  });
  it("cut swaps instantly", () => {
    expect(o("cut", 1.02, "old").opacity).toBe(0);
    expect(o("cut", 1.02, "new").x).toBeCloseTo(.5);
  });
});


describe("automatic retirement", () => {
  const scene = Scene.parse({ scene: "crowded", objects: Array.from({ length: MAX_VISIBLE + 2 }, (_, i) => ({ id: `o${i}`, type: "text", text: `${i}` })), beats: [] });
  // o0..o4 arrive in beat 0, o5..o9 in beat 1: only objects from an earlier beat may retire
  const says = [{ start: 0, end: 4.9, verb: "say" as const, beat: 0, args: {} }, { start: 5, end: 15, verb: "say" as const, beat: 1, args: {} }];
  const creates = scene.objects.map((o, i) => ({ start: i, end: i + .1, verb: "create" as const, target: o.id, args: {}, beat: i < 5 ? 0 : 1 }));
  const tl = { totalSec: 15, insertedSilences: [], events: [...says, ...creates].sort((a, b) => a.start - b.start) };

  it("retires oldest first, fades over timeline time, and reconstructs on backward seek", () => {
    const mid = applyEventsAt(scene, tl, 8.1 + RETIRE_SEC / 2);
    expect(mid.objects.get("o0")!.opacity).toBeCloseTo(.5);
    expect(mid.objects.get("o1")!.opacity).toBe(1);
    const end = applyEventsAt(scene, tl, 10);
    expect(end.objects.get("o0")!.visible).toBe(false);
    expect(end.objects.get("o1")!.visible).toBe(false);
    expect([...end.objects.values()].filter(o => o.visible)).toHaveLength(MAX_VISIBLE);
    expect(applyEventsAt(scene, tl, 8.1 + RETIRE_SEC / 2)).toEqual(mid);
    expect(applyEventsAt(scene, tl, 7).objects.get("o0")!.opacity).toBe(1);
  });

  it("protects future narration targets and long anchor words, including sub-targets", () => {
    const anchored = { ...tl, events: [...says, ...creates, { start: 8.2, end: 8.3, anchorEnd: 11, verb: "highlight" as const, target: "o0.slot[0]", args: {}, beat: 0 }].sort((a, b) => a.start - b.start) };
    const state = applyEventsAt(scene, anchored, 10);
    expect(state.objects.get("o0")!.opacity).toBe(1);
    expect(state.objects.get("o1")!.visible).toBe(false);
    expect(state.objects.get("o2")!.visible).toBe(false);
    expect(applyEventsAt(scene, anchored, 11).objects.get("o0")!.opacity).toBe(1);
  });

  it("keeps all objects when all are still anchored", () => {
    const anchored = { ...tl, events: [...says, ...creates.map(e => ({ ...e, anchorEnd: 12 }))].sort((a, b) => a.start - b.start) };
    expect([...applyEventsAt(scene, anchored, 10).objects.values()].filter(o => o.visible)).toHaveLength(MAX_VISIBLE + 2);
  });
});


it("protects legacy saved narration targets through their entire beat", () => {
  const scene = Scene.parse({ scene: "legacy", objects: Array.from({ length: 10 }, (_, i) => ({ id: `o${i}`, type: "text", text: `${i}` })), beats: [] });
  const tl = { totalSec: 4, insertedSilences: [], events: [
    { start: 0, end: 3, verb: "say" as const, beat: 0, args: {} },
    { start: 3.25, end: 4, verb: "say" as const, beat: 1, args: {} },
    ...scene.objects.map(o => ({ start: 0, end: .1, verb: "create" as const, target: o.id, args: {}, beat: 0 })),
  ].sort((a, b) => a.start - b.start) };
  expect([...applyEventsAt(scene, tl, 2).objects.values()].filter(o => o.visible)).toHaveLength(10);
  const end = applyEventsAt(scene, tl, 4);
  expect(end.objects.get("o0")!.visible).toBe(false);
  expect(end.objects.get("o1")!.visible).toBe(false);
  expect(end.objects.get("o2")!.visible).toBe(true);
});

it("never retires parts of the frame built in the current beat (a template with more than MAX_VISIBLE parts)", () => {
  const scene = Scene.parse({ scene: "frame", objects: Array.from({ length: 11 }, (_, i) => ({ id: `o${i}`, type: "text", text: `${i}` })), beats: [] });
  const tl = { totalSec: 6, insertedSilences: [], events: [
    { start: 0, end: 6, verb: "say" as const, beat: 0, args: {} },
    ...scene.objects.map((o, i) => ({ start: i * .3, end: i * .3 + .1, anchorEnd: i * .3 + .2, verb: "create" as const, target: o.id, args: {}, beat: 0 })),
  ] };
  for (const t of [3.5, 6]) expect([...applyEventsAt(scene, tl, t).objects.values()].filter(o => o.visible && o.opacity === 1)).toHaveLength(11);
});

describe("reduced motion", () => {
  const scene = Scene.parse({ scene: "rm", objects: [{ id: "a", type: "text", text: "hi", x: .5, y: .5 }, { id: "b", type: "icon", name: "rocket", x: .3, y: .5 }], beats: [] });
  const tl = { totalSec: 3, insertedSilences: [], events: [
    { start: 0, end: 3, verb: "say" as const, beat: 0, args: {} },
    { start: .1, end: .5, verb: "create" as const, target: "a", args: { style: "slide", edge: "right" }, beat: 0 },
    { start: .1, end: .5, verb: "create" as const, target: "b", args: { style: "pop" }, beat: 0 },
    { start: 1, end: 1.4, verb: "camera" as const, args: { shake: .05 }, beat: 0 },
  ] };
  it("fades in place: no slide, no scale, no shake; same timing", () => {
    const full = applyEventsAt(scene, tl, .2, false), calm = applyEventsAt(scene, tl, .2, true);
    expect(full.objects.get("a")!.x).not.toBe(.5);
    expect(calm.objects.get("a")!.x).toBe(.5);
    expect(calm.objects.get("b")!.scale).toBe(1);
    expect(calm.objects.get("a")!.opacity).toBe(full.objects.get("a")!.opacity);
    expect(applyEventsAt(scene, tl, 1.1, true).camera!.shake).toBe(0);
    expect(applyEventsAt(scene, tl, 1.1, false).camera!.shake).not.toBe(0);
  });
});
