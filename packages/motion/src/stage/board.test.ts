import { compileOps } from "../dsl/ops";
import { describeScene } from "./describe";
import { expect, it, vi } from "vitest";
import { expandTemplates } from "../dsl/templates";
import { Scene } from "../dsl/schema";
import { compile } from "../dsl/compile";
import { displayedFrame, endBoard } from "./board";
import { buildGif } from "./extras";
import { frameSchedule } from "./pacing";

const scene = Scene.parse(expandTemplates({ beats: [
  { say: "Compare", template: "array", data: { values: [2, 3] } },
  { say: "Pause", template: "gif", data: { query: "traffic jam" } },
  { say: "Continue", keep: true, actions: [{ do: "highlight", target: "arr.slot[0]", at: "Continue" }] },
] }).scene);
const tl = compile(scene, ["Compare", "Pause", "Continue"].map(word => ({ words: [{ word, start: 0, end: 1 }], duration: 2 })), 0);

it("does not clear the drawing for unavailable media and restores it after a successful cutaway", () => {
  const visible = (t: number, ...ids: string[]) => [...displayedFrame(scene, tl, t, new Set(ids)).objects.values()].filter(s => s.visible).map(s => s.id);
  expect(visible(3)).toEqual(["arr"]);
  expect(visible(3, "gif")).toEqual(["gif"]);
  expect(visible(4.2, "gif")).toEqual(["arr"]);
  expect(visible(3)).toEqual(["arr"]);
  expect(endBoard(scene, tl).map(o => o.id)).toEqual(["arr"]);
});

it("tries a second image after a CDN error, shows no raw query and cleans up", () => {
  const container = document.createElement("div"), loaded = vi.fn();
  const gif = buildGif({ id: "g", type: "gif", query: "do not print", caption: "placeholder",
    src: "https://g/first", alternates: ["https://g/second"] }, container, () => undefined, loaded);
  expect(container.textContent).toBe("");
  container.querySelector("img")!.dispatchEvent(new Event("error"));
  expect(container.querySelector("img")!.src).toBe("https://g/second");
  expect(loaded).not.toHaveBeenCalled();
  container.querySelector("img")!.dispatchEvent(new Event("load"));
  expect(loaded).toHaveBeenCalledOnce();
  gif.dispose();
  expect(container.querySelector("img")).toBeNull();
});

it("skips idle drawing work and samples the first frame after each action or seek", () => {
  const frame = frameSchedule(scene, tl);
  expect(frame(.1, .2)).toBe(true);
  expect(frame(1, 1.2)).toBe(false);
  expect(frame(1, 2.3)).toBe(true);
  expect(frame(3, 1)).toBe(true);
  expect(frame(4.7, 4.9)).toBe(true);
  expect(frame(5, 5.4)).toBe(false);
});

it("keeps the end of an actual tree insertion and queue operation on screen, including for the tutor", () => {
  const original = Scene.parse({ scene: "structures", objects: [
    { id: "tree", type: "Tree", kind: "bst", init: [5, 2] },
    { id: "line", type: "Queue", init: ["A", "B"] },
  ], beats: [{ say: "Start then change", actions: [
    { at: "@0", do: "create", target: "tree" },
    { at: "@0", do: "create", target: "line" },
    { at: "change", do: "op", target: "tree", op: "insert", args: [7] },
    { at: "change", do: "op", target: "line", op: "dequeue", args: [] },
  ] }] });
  const audio = [{ words: ["Start", "then", "change"].map((word, i) => ({ word, start: i, end: i + .75 })), duration: 5 }];
  const timeline = compileOps(original, audio, 0);
  const state = (t: number) => describeScene(original, displayedFrame(original, timeline, t, new Set()));
  expect(state(4.99)).toContain("5, 2, 7");
  expect(state(1.2)).not.toContain("5, 2, 7");
  const board = endBoard(original, timeline);
  expect(board).toMatchObject([{ init: [5, 2, 7] }, { init: ["B"] }]);
  const next = Scene.parse(expandTemplates({ beats: [{ say: "Start then change", keep: true }] }, board).scene);
  expect(describeScene(next, displayedFrame(next, compileOps(next, audio, 0), 0, new Set()))).toContain("5, 2, 7");
});

it("keeps a connected diagram intact when the edge count takes it over the object budget", () => {
  const nodes = Array.from({ length: 6 }, (_, i) => ({ id: "n" + i, label: String(i) }));
  const edges = nodes.slice(1).map((node, i) => ({ from: nodes[i].id, to: node.id }));
  const diagram = Scene.parse(expandTemplates({ beats: [
    { say: "Show every step in the process", template: "diagram", data: { nodes, edges } },
  ] }).scene);
  const timeline = compile(diagram, [{ duration: 10, words: nodes.map((n, i) => ({ word: n.label, start: i, end: i + .4 })) }], 0);
  expect(endBoard(diagram, timeline)).toHaveLength(nodes.length + edges.length);
});

it("does not show a legacy reaction intent as content", () => {
  const legacy = { ...tl, events: [...tl.events, { start: 5, end: 6, beat: 3, verb: "reaction" as const, args: { intent: "search phrase" } }] };
  expect(displayedFrame(scene, legacy, 5.5, new Set()).reaction).toBeNull();
});

it("keeps transforms and the figure and code clocks across serialized chunks without carrying a highlight", () => {
  const original = Scene.parse({ scene: "join", objects: [
    { id: "tile", type: "shape", shape: "rect", x: .35, y: .5 },
    { id: "image", type: "figure", src: "local.png", duration: 8 },
    { id: "example", type: "code", lines: ["abc", "def"], highlight: [[0, 0], [1, 1]], duration: 4 },
  ], beats: [{ say: "First change this", actions: [
    ...["tile", "image", "example"].map(target => ({ at: "@0", do: "create", target })),
    { at: "change", do: "transform", target: "tile", scale: .7, scaleX: .63, rotate: .41, color: "#008aff" },
    { at: "this", do: "highlight", target: "tile" },
  ] }] });
  const audio = [{ words: [{ word: "First", start: 0, end: .8 }, { word: "change", start: 1, end: 2 },
    { word: "this", start: 2.9, end: 3 }], duration: 3 }];
  const timeline = compile(original, audio, 0);
  const resume = (prev: Scene, t: typeof timeline) => {
    const board = JSON.parse(JSON.stringify(endBoard(prev, t)));
    const next = Scene.parse(expandTemplates({ beats: [{ say: "First change this", keep: true }] }, board).scene);
    return { next, tl: compile(next, audio, 0) };
  };
  const { next, tl } = resume(original, timeline);
  const before = displayedFrame(original, timeline, 3, new Set()).objects;
  const after = displayedFrame(next, tl, 0, new Set()).objects;
  expect(before.get("tile")!.scale).toBeGreaterThan(.7);
  expect(after.get("tile")).toMatchObject({ sx: .63, rotation: .41, color: 0x008aff, hl: 0 });
  expect(after.get("tile")!.scale).toBeCloseTo(.7);
  expect(after.get("image")!.focus).toEqual(before.get("image")!.focus);
  expect(after.get("example")!.range).toEqual([1, 1]);
  const again = resume(next, tl);
  expect(displayedFrame(again.next, again.tl, 0, new Set()).objects.get("image")!.age).toBe(6);
  expect(displayedFrame(next, tl, 0, new Set()).objects).toEqual(after);
});

it("only schedules frames on code changes, while panning or while a loop is visible", () => {
  const make = (object: object) => {
    const s = Scene.parse({ scene: "pause", objects: [{ ...object, id: "x" }], beats: [
      { say: "show hide", actions: [{ at: "@0", do: "create", target: "x", duration: .5 },
        { at: "hide", do: "fade", target: "x", to: 0, duration: .25 }] },
    ] });
    return frameSchedule(s, compile(s, [{ duration: 20, words: [
      { word: "show", start: 0, end: .9 }, { word: "hide", start: 15, end: 16 },
    ] }], 0));
  };
  const code = make({ type: "code", lines: ["abc", "def", "ghi"], highlight: [[0, 0], [1, 1], [2, 2]], duration: 12 });
  expect(code(3.99, 4.02)).toBe(true);
  expect(code(4.1, 7.9)).toBe(false);
  expect(code(7, 9)).toBe(true);
  const requests = Array.from({ length: 1200 }, (_, i) => code(i / 60, (i + 1) / 60));
  expect(requests.filter(Boolean).length).toBeLessThan(60); // Under a second of draws in a 20-second clip.
  const figure = make({ type: "figure", src: "example.png", duration: 5 });
  expect(figure(4, 4.1)).toBe(true);
  expect(figure(6, 7)).toBe(false);
  const typing = make({ type: "shape", shape: "rect", typing: true });
  expect(typing(6, 7)).toBe(true);
  expect(typing(15.1, 15.4)).toBe(true);
  expect(typing(16, 17)).toBe(false);
});

it("retains movement relative to automatic layout and keeps cutaways out of a zoom", () => {
  const zoom = { x: .43, y: .5, zoom: 1.6 };
  const original = Scene.parse({ scene: "relative", initialCamera: zoom,
    objects: [{ id: "caption", type: "text", text: "Same place" }], beats: [
      { say: "Now move", actions: [{ at: "@0", do: "create", target: "caption" },
        { at: "move", do: "move", target: "caption", to: [.6, .7] }] },
    ] });
  const audio = [{ words: [{ word: "Now", start: 0, end: .5 }, { word: "move", start: 1, end: 1.5 }], duration: 2 }];
  const board = endBoard(original, compile(original, audio, 0));
  expect(board[0].x).toBeUndefined();
  expect(board[0].y).toBeUndefined();
  const next = Scene.parse(expandTemplates({ beats: [{ say: "Now move", keep: true }] }, board).scene);
  expect(displayedFrame(next, compile(next, audio, 0), 0, new Set()).objects.get("caption")).toMatchObject({ x: .6, y: .7 });
  const closeup = { ...scene, initialCamera: zoom };
  expect(displayedFrame(closeup, tl, 3, new Set(["gif"])).camera?.zoom).toBe(1);
  expect(displayedFrame(closeup, tl, 3, new Set()).camera?.zoom).toBe(1.6);
  expect(displayedFrame(closeup, tl, 5, new Set(["gif"])).camera?.zoom).toBe(1.6);
});

it("falls through a decode rejection and ignores a late completion after a seek",async()=>{
  const layer=document.createElement("div"), ready=vi.fn();
  const g=buildGif({id:"gif",type:"gif",query:"private words",src:"https://g/a",alternates:["https://g/b"]},layer,()=>undefined,ready);
  const first=layer.querySelector("img")!;
  first.decode=async()=>{ throw Error("bad image"); };
  first.dispatchEvent(new Event("load"));
  await Promise.resolve();
  const second=layer.querySelector("img")!;
  expect(second.src).toBe("https://g/b");
  let finish!:()=>void;
  second.decode=()=>new Promise(r=>{finish=r;});
  second.dispatchEvent(new Event("load"));
  g.dispose();
  finish();
  await Promise.resolve();
  expect(ready).not.toHaveBeenCalled();
  expect(layer.textContent).toBe("");
});
