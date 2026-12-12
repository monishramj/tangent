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
