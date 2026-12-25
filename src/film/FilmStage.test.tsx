import { StrictMode, createRef } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setDevOn, setKnob } from "../devmode/knobs";
import { MASCOT_ART, mountFilm, parseFilmArt } from "@motion/film";
import FilmStage from "./FilmStage";
import type { FilmScene } from "./types";

vi.mock("@motion/film", () => ({
  MASCOT_ART: "<svg id='mascot'></svg>",
  ACCENT: "#BC4749",
  LETTER_CHALK: 0.65,
  mountFilm: vi.fn(),
  parseFilm: vi.fn(),
  parseFilmArt: vi.fn(),
}));

const film: FilmScene = { sheet: "", art: "<svg id='extra'></svg>", timing: { says: [], segs: [], t: [] }, tex: {} };
const item = { id: "title", type: "label", state: "Hello", box: [500, 350, 1100, 460] as [number, number, number, number] };
const ctx = {
  save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), beginPath: vi.fn(), ellipse: vi.fn(), stroke: vi.fn(),
  roundRect: vi.fn(), fill: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), fillText: vi.fn(), drawImage: vi.fn(),
};
function instance() {
  let resolve!: () => void;
  const ready = new Promise<void>(r => { resolve = r; });
  return { resolve, ready, usable: ready, moving: () => true, draw: vi.fn(), destroy: vi.fn(), visible: vi.fn((_t: number) => [item]), problems: [], audit: () => [],
    pose: () => undefined, cameraAt: () => ({ x: 800, y: 450, z: 1 }) };
}
let width: number;
let resized: () => void;
beforeEach(() => {
  width = 900;
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resized = callback; }
    observe() {}
    disconnect() {}
  });
  vi.stubGlobal("devicePixelRatio", 2);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({ width }) as DOMRect);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,FRAME");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.mocked(mountFilm).mockReset();
});

it("keeps the latest time through readiness and draws at most 60 frames a second", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  const engine = instance();
  vi.mocked(mountFilm).mockReturnValue(engine);
  const drawRef = createRef<(t: number) => void>();
  const visibleRef = createRef<typeof engine.visible>();
  const snapshotRef = createRef<(w?: number) => Promise<string | null>>();
  const annotateRef = createRef<NonNullable<React.ComponentProps<typeof FilmStage>["annotateRef"]>["current"]>();
  let playing = true;
  const view = render(<FilmStage {...{ film, drawRef, visibleRef, snapshotRef, annotateRef }} isPlaying={() => playing} />);
  drawRef.current?.(2);
  drawRef.current?.(4);
  expect(engine.draw).not.toHaveBeenCalled();
  await act(async () => engine.resolve());
  expect(engine.draw.mock.calls).toEqual([[4]]);
  expect(parseFilmArt).toHaveBeenCalledWith(film.art + MASCOT_ART);
  expect(view.container.querySelector("canvas")).toMatchObject({ width: 1424, height: 801 });
  drawRef.current?.(4.01);
  expect(engine.draw.mock.calls).toEqual([[4]]);
  await vi.advanceTimersByTimeAsync(16);
  drawRef.current?.(4.02);
  expect(engine.draw.mock.calls).toEqual([[4], [4.02]]);
  playing = false;
  drawRef.current?.(1.123);
  expect(engine.draw).toHaveBeenLastCalledWith(1.123);
  await vi.advanceTimersByTimeAsync(1000);
  expect(engine.draw).toHaveBeenCalledTimes(3);
  expect(visibleRef.current?.(1.123)).toEqual([item]);
  annotateRef.current?.([
    { kind: "circle", target: "title" }, { kind: "highlight", target: "title" },
    { kind: "arrow-to", target: "title" }, { kind: "label", target: "title", text: "Here" },
    { kind: "label", target: "gone", text: "Offscreen" },
  ]);
  expect(ctx.ellipse).toHaveBeenCalledOnce();
  expect(ctx.roundRect).toHaveBeenCalledOnce();
  expect(ctx.moveTo).toHaveBeenCalled();
  expect(ctx.fillText).toHaveBeenCalledExactlyOnceWith("Here", 500, 338, 1088);
  expect(await snapshotRef.current?.(480)).toBe("FRAME");
  expect(ctx.drawImage).toHaveBeenLastCalledWith(expect.any(HTMLCanvasElement), 0, 0, 480, 270);
  annotateRef.current?.([]);
  expect(ctx.ellipse).toHaveBeenCalledOnce();
  view.unmount();
  expect(engine.destroy).toHaveBeenCalledOnce();
  expect(drawRef.current).toBeNull();
});

it("keeps the current frame during a debounced resize and ignores StrictMode's discarded mount", async () => {
  vi.useFakeTimers();
  const discarded = instance(), initial = instance(), replacement = instance();
  vi.mocked(mountFilm).mockReturnValueOnce(discarded).mockReturnValueOnce(initial).mockReturnValueOnce(replacement);
  const view = render(<StrictMode><FilmStage film={film} /></StrictMode>);
  expect(discarded.destroy).toHaveBeenCalledOnce();
  await act(async () => { discarded.resolve(); initial.resolve(); });
  expect(discarded.draw).not.toHaveBeenCalled();
  const first = view.container.querySelector("canvas");
  width = 660;
  resized();
  await vi.advanceTimersByTimeAsync(180);
  expect(mountFilm).toHaveBeenCalledTimes(2);
  width = 550;
  resized();
  await vi.advanceTimersByTimeAsync(179);
  expect(mountFilm).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(mountFilm).toHaveBeenCalledTimes(3);
  expect(view.container.querySelector("canvas")).toBe(first);
  expect(initial.destroy).toHaveBeenCalledOnce();
  await act(async () => replacement.resolve());
  expect(view.container.querySelector("canvas")).toMatchObject({ width: 1100, height: 619 });
});

it("redraws the open film when a look variable changes in developer mode", async () => {
  setDevOn(true);
  vi.mocked(mountFilm).mockImplementation(() => { const engine = instance(); engine.resolve(); return engine; });
  render(<FilmStage film={film} />);
  await act(async () => {});
  expect(vi.mocked(mountFilm).mock.lastCall?.[5]).toMatchObject({ letterChalk: 0.65 });
  await act(async () => { setKnob("look.letters", 0.3); });
  expect(vi.mocked(mountFilm).mock.lastCall?.[5]).toMatchObject({ letterChalk: 0.3 });
  setKnob("look.letters", undefined);
  setDevOn(false);
});

it("rebakes at the exact selected width without moving the clock, releases the old canvas, and ignores fixed-width resizes", async () => {
  vi.useFakeTimers();
  const first = instance(), second = instance();
  vi.mocked(mountFilm).mockReturnValueOnce(first).mockReturnValueOnce(second);
  const drawRef = createRef<(t: number) => void>();
  const view = render(<FilmStage film={film} quality="Auto" drawRef={drawRef} />);
  await act(async () => first.resolve());
  const old = view.container.querySelector("canvas")!;
  expect(old.width).toBe(1424);
  view.rerender(<FilmStage film={film} quality="4K" drawRef={drawRef} isPlaying={() => true} />);
  expect(vi.mocked(mountFilm).mock.lastCall?.[0].width).toBe(3840);
  expect(vi.mocked(mountFilm).mock.lastCall?.[5]).toMatchObject({ strictRasters: true });
  expect(view.container.querySelector("canvas")).toBe(old);
  drawRef.current?.(5.25);
  await act(async () => second.resolve());
  expect(second.draw).toHaveBeenLastCalledWith(5.25);
  expect(old.width).toBe(0);
  const current = view.container.querySelector("canvas")!;
  expect(current.width).toBe(3840);
  width = 240;
  resized();
  await act(async () => { await vi.advanceTimersByTimeAsync(180); });
  expect(mountFilm).toHaveBeenCalledTimes(2);
  view.unmount();
  expect(current.width).toBe(0);
});

it("falls through lower qualities on allocation failure and reports what was applied", async () => {
  const engine = instance(), onQuality = vi.fn();
  const widths: number[] = [];
  vi.mocked(mountFilm).mockImplementation(canvas => {
    widths.push(canvas.width);
    if (canvas.width > 1920) throw new Error("canvas unavailable");
    return engine;
  });
  const drawRef = createRef<(t: number) => void>();
  render(<FilmStage film={film} quality="4K" drawRef={drawRef} onQuality={onQuality} />);
  await act(async () => engine.resolve());
  expect(widths).toEqual([3840, 2560, 1920]);
  expect(onQuality).toHaveBeenCalledWith({
    requested: "4K", applied: "1080p", width: 1920, notice: expect.stringContaining("Using 1080p."),
  });
});
