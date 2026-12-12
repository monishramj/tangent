import { act, cleanup, render } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { Scene } from "@motion/dsl/schema";
import type { Timeline } from "@motion/dsl/compile";
import Stage from "./Stage";

const mocks = vi.hoisted(() => ({ render: vi.fn(), renderers: [] as { draw: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> }[] }));
vi.mock("pixi.js", () => ({ Application: class {
  canvas = document.createElement("canvas");
  renderer = { on: vi.fn(), off: vi.fn() };
  init = vi.fn(async () => {});
  render = mocks.render;
  destroy = vi.fn();
} }));
vi.mock("@motion/stage/renderer", () => ({ SceneRenderer: class {
  draw = vi.fn(); destroy = vi.fn(); setAnnotations = vi.fn();
  constructor() { mocks.renderers.push(this); }
} }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); mocks.renderers.length = 0; });
const scene: Scene = { scene: "test", objects: [{ id: "a", type: "text", text: "A" }], beats: [] } as Scene;
const timeline: Timeline = { totalSec: 2, insertedSilences: [], events: [{ start: 0, end: .1, verb: "create", target: "a", args: {}, beat: 0 }] };

it("replaces a renderer once and never redraws the old scene on seek or rejoin", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const drawRef = createRef<((t: number) => void) | null>();
  const props = { scene, timeline, drawRef };
  const view = render(<Stage {...props} />);
  await act(async () => {});
  const [old] = mocks.renderers;
  act(() => drawRef.current!(2));
  view.rerender(<Stage {...props} scene={{ ...scene, scene: "next" }} />);
  expect(old.destroy).toHaveBeenCalledOnce();
  expect(mocks.renderers).toHaveLength(2);
  const incoming = mocks.renderers[1];
  for (const t of [0, .1, .2, .4, 1, .2, .2]) {
    act(() => drawRef.current!(t));
    expect(incoming.draw.mock.lastCall![0].objects.get("a").age).toBe(Math.min(t, .2));
  }
  expect(old.draw).toHaveBeenCalledTimes(2);
  expect(incoming.draw).toHaveBeenCalledTimes(5); // idle frames stay on the canvas
  cleanup();
  expect(incoming.destroy).toHaveBeenCalledOnce();
  expect(drawRef.current).toBeNull();
});
