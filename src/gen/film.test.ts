// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { LLMProvider } from "../llm/provider";
import { supportSet } from "./grounding";
import type { FilmTools } from "../film/inspect";
import { streamVideo, type PipelineEvent } from "../pipeline/streamVideo";
import { applyEdits, describePieces, filmTiming, generateFilmScript, inventedNumbers, neverShow, targetScenes, tidySheet } from "./film";

const art = `<svg id="block" viewBox="0 0 120 120" data-spots="top:60,0"><g id="block-lid"><rect x="0" y="0" width="120" height="20" fill="#F5F5F4"/></g><rect x="0" y="20" width="120" height="100" fill="#F5F5F4"/></svg>`;
const line = (say: string, extra = {}) => ({ say, treatment: "process", see: "the block", breath: 0.5, during_breath: "it rests", ...extra });
const script = (says: string[], extra = {}) => JSON.stringify({ drawings: [{ id: "block", what: "a block", parts: [] }], beats: says.map(say => line(say)), ...extra });
const sheet = `PLACE\npiece b block 800 600 1\nSTEPS\n1 "The block" show b\n1 end+0.1 light b`;
const kind = (prompt: string) => prompt.startsWith("You write and storyboard") ? "script" : prompt.startsWith("You draw the pieces") ? "art"
  : prompt.includes("You already wrote this cue sheet") ? "repair" : prompt.startsWith("You animate") ? "motion" : prompt.startsWith("The image shows") ? "review" : "other";
const clean: FilmTools = { inspect: async () => [], frames: async () => null };
/** One second per word, then each beat's own pause. */
const ttsAlign = vi.fn(async (segments: string[], options?: { gapSec?: number[] }) => {
  let at = 0;
  const words: { word: string; start: number; end: number }[] = [], spans: { start: number; end: number }[] = [];
  segments.forEach((text, i) => {
    const start = at;
    for (const word of text.split(" ")) { words.push({ word, start: at, end: at + 1 }); at++; }
    spans.push({ start, end: at });
    at += options?.gapSec?.[i] ?? 0;
  });
  return { wavPath: "/tmp/a.wav", sec: at, words, segments: spans };
});
const collect = async (stream: AsyncIterable<PipelineEvent>) => { const out: PipelineEvent[] = []; for await (const e of stream) out.push(e); return out; };

describe("cue sheet text", () => {
  it("puts swapped piece names back in order and splits cues only the narration can split", () => {
    const tidy = tidySheet(`PLACE\nblock b 800 600 1\npiece c block 100 600 1\nmascot guy 10 20 1.5\nSTEPS\n1 homing in on two show b\n1 "block" light b\n1 end+0.2 hide b`, ["block"], ["It's homing in on two."]);
    expect(tidy.split("\n")).toEqual(["PLACE", "piece b block 800 600 1", "piece c block 100 600 1", "piece guy mascot 10 20 1.5", "STEPS",
      '1 "homing in on two" show b', '1 "block" light b', "1 end+0.2 hide b"]);
  });

  it("applies line edits and ignores ones that quote nothing real", () => {
    expect(applyEdits("a 1\nb 2\nc 3", "- b  2\n+ b 4\n= c 3\n+ d 5\n- nope\n+ lost")).toEqual({ sheet: "a 1\nb 4\nc 3\nd 5", applied: 3 });
  });

  it("describes what was really drawn", () => {
    expect(describePieces(art)).toBe("block 120x120. spots (from its top left, unscaled): top:60,0. parts: lid.");
  });
});

describe("numbers on screen", () => {
  const support = supportSet("42 divided by 8 leaves 2");
  const found = (line: string) => inventedNumbers(`PLACE\n${line}\nSTEPS`, support).flatMap(i => i.numbers);
  it("flags values nobody stated and lets computed ones and variables through", () => {
    expect(found(String.raw`math m 0 0 90 "\frac{[[n|14]]}{[[s|5]]}"`)).toEqual(["14", "5"]);
    expect(found(String.raw`math m 0 0 90 "\frac{[[n|42]]}{[[s|8]]}"`)).toEqual([]);
    expect(found(String.raw`math m 0 0 90 "\frac{2xh + h^2}{h}"`)).toEqual([]);
    expect(found('label l 0 0 40 "97% hits"')).toEqual(["97%"]);
    expect(found('num n 0 0 40 "slope {slope L 1}"')).toEqual([]);
  });

  it("takes a thing out of every show and morph, and leaves the rest alone", () => {
    expect(neverShow('PLACE\nmath m 1 2 90 "14"\nSTEPS\n1 "a b" show m\n1 end+0.2 show k m at t.top\n2 "c" morph e m\n2 "c" hide m', ["m"]))
      .toBe('PLACE\nmath m 1 2 90 "14"\nSTEPS\n1 end+0.2 show k at t.top\n2 "c" hide m');
  });
});

it("gives every spoken token a time, also those the aligner skipped", () => {
  const timing = filmTiming(["One 2 three.", "Four."], [
    { words: [{ word: "One", start: 0, end: 0.5 }, { word: "three.", start: 2, end: 2.5 }], duration: 4 },
    { words: [{ word: "Four.", start: 0.1, end: 0.6 }], duration: 1 },
  ], [{ start: 0, end: 2.5 }, { start: 4, end: 4.6 }]);
  expect(timing.t).toEqual([[0, 1, 2], [4.1]]);
  expect(timing.segs).toEqual([[0, 2.5], [4, 4.6]]);
});

describe("film script", () => {
  it("cuts a line whose number the source never states when the rewrite keeps it", async () => {
    const complete = vi.fn(async (prompt: string) => prompt.includes("These broke the rules") ? '{"1":"It is still 97 percent faster."}'
      : script(["The block rests on a shelf.", "That makes 97 percent of them faster.", "Then the block moves away.", "The shelf stays."], { plan: ["all"] }));
    const result = await generateFilmScript({ sectionMarkdown: "A block rests on a shelf.", provider: { complete } });
    expect(result.beats.map(b => b.say)).toEqual(["The block rests on a shelf.", "Then the block moves away.", "The shelf stays."]);
    expect(result.drawings.map(d => d.id)).toEqual(["block"]);
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it("plans at least one scene and more for longer text", () => {
    expect(targetScenes("short text", "standard")).toBe(1);
    expect(targetScenes("word ".repeat(4000), "standard")).toBeGreaterThan(2);
  });
});

describe("film pipeline", () => {
  const says = ["The block rests here.", "The block moves away."];
  const provider = (answers: Partial<Record<string, () => string>> = {}) => {
    const calls: string[] = [];
    const complete: LLMProvider["complete"] = async prompt => {
      const k = kind(prompt);
      calls.push(k);
      if (answers[k]) return answers[k]!();
      return k === "script" ? script(says.map(s => prompt.includes("Write scene 2") ? s.replace("block", "shelf") : s), { plan: ["one", "two"] }) : k === "art" ? art : k === "motion" ? sheet : "[]";
    };
    return { complete, calls };
  };

  it("streams each planned scene with its film, its pauses and plain narration beats", async () => {
    const p = provider();
    const events = await collect(streamVideo({ sectionMarkdown: "The block rests. The shelf moves.", provider: p, ttsAlign, film: clean }));
    const scenes = events.flatMap(e => e.type === "scene" ? [e] : []);
    expect(scenes.map(s => s.sceneId)).toEqual(["scene-1", "scene-2"]);
    expect(scenes[0].film).toMatchObject({ sheet, art, timing: { says, segs: [[0, 4], [4.5, 8.5]] } });
    expect(scenes[0].scene).toEqual({ scene: "scene-1", objects: [], beats: says.map(say => ({ say, actions: [] })) });
    expect(scenes[0].timeline.totalSec).toBe(9);
    expect(ttsAlign).toHaveBeenCalledWith(says, expect.objectContaining({ gapSec: [0.5, 0.5] }));
  });

  it("keeps a repair only when it leaves fewer problems", async () => {
    const better = provider({ repair: () => '- 1 end+0.1 light b\n+ 1 end+0.4 light b' });
    const inspect = vi.fn(async (film: { sheet: string }) => film.sheet.includes("end+0.4") ? [] : ["b overlaps c (1-2 s, 9 frames)"]);
    const run = async (tools: FilmTools, p: LLMProvider) => (await collect(streamVideo({ sectionMarkdown: "The block rests.", provider: p, ttsAlign, film: tools }))).find(e => e.type === "scene");
    expect((await run({ ...clean, inspect }, better))?.film?.sheet).toContain("end+0.4");
    const worse = { ...clean, inspect: vi.fn(async (film: { sheet: string }) => film.sheet.includes("end+0.4") ? ["a", "b"] : ["b overlaps c (1-2 s, 9 frames)"]) };
    expect((await run(worse, better))?.film?.sheet).toBe(sheet);
  });

  it("retries only the broken step, then skips the scene and goes on", async () => {
    let draws = 0;
    const flaky = provider({ art: () => { draws++; return "sorry"; } });
    ttsAlign.mockClear();
    const events = await collect(streamVideo({ sectionMarkdown: "The block rests.", provider: flaky, ttsAlign, film: clean }));
    expect(events.filter(e => e.type === "error")).toMatchObject([{ sceneId: "scene-1", scope: "scene" }, { sceneId: "scene-2", scope: "scene" }]);
    expect(ttsAlign).toHaveBeenCalledTimes(2); // once per scene: good audio survives the retry
    expect(draws).toBeGreaterThan(2);
  });

  it("looks at real frames from the second scene on", async () => {
    const p = provider({ review: () => "OK" });
    await collect(streamVideo({ sectionMarkdown: "The block rests.", provider: p, ttsAlign, film: { ...clean, frames: async () => "png" } }));
    expect(p.calls.filter(k => k === "review")).toHaveLength(1);
  });
});
