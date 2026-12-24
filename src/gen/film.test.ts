// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { setDevOn, setKnob } from "../devmode/knobs";
import type { LLMProvider } from "../llm/provider";
import { supportSet } from "./grounding";
import type { FilmTools } from "../film/inspect";
import { streamVideo, type FilmRun, type PipelineEvent } from "../pipeline/streamVideo";
import { Blocked } from "../llm/steady";
import { applyEdits, deliveryOf, describePieces, filmTiming, fitDrawingLayout, finishFilm, generateFilmArt, generateFilmScript, inventedNumbers, neverShow, rampSceneSeconds, targetScenes, tidySheet } from "./film";
import { mascotAlternatives } from "./filmEdits";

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

  it("keeps a lit formula term on screen when it is switched off", () => {
    const steps = (sheet: string) => tidySheet(sheet, ["lamp"], ["a"]).split("\n").slice(-4);
    expect(steps(`PLACE\nmath q 1 2 80 "[[a|x]]"\npiece l lamp 1 2 1\nSTEPS\n1 "a" light q.a\n1 end+0.2 off q.a\n1 "a" light l.glow\n1 "a" off l.glow`))
      .toEqual(['1 "a" light q.a', "1 end+0.2 dim q.a", '1 "a" light l.glow', '1 "a" off l.glow']);
    expect(steps(`PLACE\nmath q 1 2 80 "[[a|x]]"\nSTEPS\n1 "a" show q\n1 "a" light q.a\n1 "a" dim q.a\n1 "a" off q.a`).pop()).toBe('1 "a" off q.a');
  });

  it("applies line edits and ignores ones that quote nothing real", () => {
    expect(applyEdits("a 1\nb 2\nc 3", "- b  2\n+ b 4\n= c 3\n+ d 5\n- nope\n+ lost")).toEqual({ sheet: "a 1\nb 4\nc 3\nd 5", applied: 3 });
  });

  it("rescales drawn spots and falls back to planned spots that the artist omitted", () => {
    const fitted = fitDrawingLayout(art, [{
      id: "block", what: "block", parts: ["lid", "handle"],
      layout: { width: 240, height: 60, spots: { top: [10, 30], centre: [120, 30] } },
    }]);
    expect(describePieces(fitted)).toBe("block 240x60. spots (from its top left, unscaled): top:120,0 centre:120,30. parts: lid.");
    expect(fitted).toContain('transform="scale(2 0.5)"');
    expect(fitted).toContain('id="block-lid"');
    expect(fitted).not.toContain('id="block-handle"');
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

it("turns moods and quoted pauses into delivery, never into words", () => {
  const plan = { treatment: "drawing", breath: 1, duringBreath: "" };
  const beats = [
    { say: "The gap, x^2 wide, closes.", visualIntent: "", film: { ...plan, mood: "serious" as const, pauses: ["x^2 wide,", "not there", "closes."] } },
    { say: "Older film.", visualIntent: "", film: plan }, { say: "Old scene.", visualIntent: "" },
  ];
  const spoken = ["The gap, x squared wide, closes.", "Older film.", "Old scene."];
  expect(deliveryOf(beats, spoken)).toEqual({ moods: ["serious", "calm", "calm"], pauses: [[4], [], []] });
});

it("reads mood and pauses from the script and survives bad ones", async () => {
  const provider: LLMProvider = { complete: async () => JSON.stringify({ drawings: [], beats: [
    line("The block lands, then it slides away.", { mood: "curious", pauses: ["lands,"] }), line("Another one waits beside the open door.", { mood: "furious", pauses: "lands" })] }) };
  const { beats } = await generateFilmScript({ sectionMarkdown: "A block lands and slides.", provider });
  expect(beats.map(b => [b.film.mood, b.film.pauses, b.say.includes("<")])).toEqual([["curious", ["lands,"], false], ["calm", [], false]]);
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
  it("preserves the film duration while shortening the opening", () => {
    expect(rampSceneSeconds(195, "25,25,35,50", 65, 14)).toEqual([25, 25, 35, 50, 60]);
    expect(rampSceneSeconds(65, "25,25,35,50", 65, 14)).toEqual([33, 32]); // too short for a 25 s opening
    expect(rampSceneSeconds(130, "25,25,35,50", 65, 14)).toEqual([25, 25, 35, 45]);
    expect(rampSceneSeconds(65, "", 65, 14)).toEqual([]);
    expect(rampSceneSeconds(65, "25,-1", 65, 14)).toEqual([]);
    expect(rampSceneSeconds(195, "25,25,35,50", 65, 2)).toEqual([25, 170]);
    const capped = rampSceneSeconds(910, "25,25,35,50", 65, 14);
    expect(capped).toHaveLength(14);
    expect(capped.slice(0, 4)).toEqual([25, 25, 35, 50]);
    expect(Math.max(...capped)).toBeLessThan(90);
    expect(capped.reduce((sum, seconds) => sum + seconds, 0)).toBe(910);
  });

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

describe("film finishing", () => {
  const timing = { says: ["The block rests here."], segs: [[0, 4]] as [number, number][], t: [[0, 1, 2, 3]] };
  const beats = [{ say: timing.says[0], visualIntent: "a block" }];

  it("uses the spoken part of a missing cue and shifts a crowded label without model repairs", async () => {
    const crowded = sheet.replace("STEPS", 'label name 800 600 20 "block"\nSTEPS').replace('"The block" show b', '"This block" show b name');
    const complete = vi.fn(async () => "OK");
    const inspect = vi.fn(async (film: { sheet: string }) => [
      ...(film.sheet.includes('"This block"') ? ['cue not spoken: 1 "This block" show b name'] : []),
      ...(film.sheet.includes("600 20") ? ["name too small (0.6–2 s, 7 frames)"] : []),
      ...(film.sheet.includes("name 800 600") ? ["name overlaps b (0.6–2 s, 7 frames)"] : []),
    ]);
    const result = await finishFilm({ cues: { sheet: crowded, prompt: "" }, art, timing, beats,
      tools: { ...clean, inspect }, provider: { complete }, source: timing.says[0], review: false, localEdits: true });
    expect(result.sheet).toContain('1 "block" show b name');
    expect(result.sheet).toContain('label name 800 680 46 "block"');
    expect(complete).not.toHaveBeenCalled();
  });

  it("makes a stickman who covers an equation smaller, and changes nothing when he is clear", () => {
    const covered = 'piece guy mascot 700 780 1.5\nmath FR 800 590 96 "x"';
    expect(mascotAlternatives(covered, ["FR overlaps guy (35.1–40.85 s, 24 frames)"])).toContain(covered.replace("780 1.5", "780 1.13"));
    expect(mascotAlternatives(covered, ["FR too small (1–2 s, 7 frames)"])).toEqual([]);
  });

  it("skips frames when the later scene is already needed", async () => {
    const frames = vi.fn(async () => "png");
    const complete = vi.fn(async () => "OK");
    expect((await finishFilm({ cues: { sheet, prompt: "" }, art, timing, beats,
      tools: { ...clean, frames }, provider: { complete }, source: timing.says[0], review: true, reviewBudgetMs: () => 0 })).sheet).toBe(sheet);
    expect(frames).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it("drops a small repair when the scene is needed, but waits for a broken one", async () => {
    const run = async (note: string, budget: number) => {
      const complete = vi.fn(async () => "");
      await finishFilm({ cues: { sheet, prompt: "" }, art, timing, beats, tools: { ...clean, inspect: async () => [note] },
        provider: { complete }, source: timing.says[0], review: false, reviewBudgetMs: () => budget, localEdits: true }).catch(() => {}); // a tiny sheet that stays broken is refused
      return complete.mock.calls.length;
    };
    expect(await run("a overlaps b (1–2 s, 4 frames)", 0)).toBe(0);
    expect(await run("a overlaps b (1–2 s, 4 frames)", 60_000)).toBe(1);
    expect(await run("unknown target: 1 end put a c", 0)).toBe(1);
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
    const inspect = vi.fn(async (film: { sheet: string }) => film.sheet.includes("end+0.4") ? [] : ["b cut off by the frame (1-2 s, 9 frames)"]);
    const run = async (tools: FilmTools, p: LLMProvider) => (await collect(streamVideo({ sectionMarkdown: "The block rests.", provider: p, ttsAlign, film: tools }))).find(e => e.type === "scene");
    expect((await run({ ...clean, inspect }, better))?.film?.sheet).toContain("end+0.4");
    const worse = { ...clean, inspect: vi.fn(async (film: { sheet: string }) => film.sheet.includes("end+0.4") ? ["a", "b"] : ["b cut off by the frame (1-2 s, 9 frames)"]) };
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

  it("starts voice and cues before the fact check, then replaces changed narration and lost cues", async () => {
    setDevOn(true);
    setKnob("gen.speculativeFilm", true);
    let release!: (result: string) => void;
    let announced!: () => void;
    const check = new Promise<string>(resolve => { release = resolve; });
    const cueStarted = new Promise<void>(resolve => { announced = resolve; });
    const block = "The block rests here.", shelf = "The shelf rests here.", tail = "Then the room goes dark.";
    const reviewed = JSON.stringify([{ beat: 0, verdict: "supported" }]);
    const complete = vi.fn(async (prompt: string) => {
      if (prompt.startsWith("Fact-check narration")) return prompt.includes(block)
        ? check : reviewed;
      if (prompt.startsWith("These narration beats were judged unsupported"))
        return JSON.stringify({ 0: { say: shelf, visualIntent: "the block" } });
      if (kind(prompt) === "script") return script([block, tail], { plan: ["one"] });
      if (kind(prompt) === "art") return art;
      if (kind(prompt) === "motion") {
        announced();
        return prompt.includes(shelf) ? sheet.replace("The block", "The shelf") : sheet;
      }
      return "[]";
    });
    try {
      ttsAlign.mockClear();
      const stream = streamVideo({ sectionMarkdown: shelf + " " + tail, provider: { complete }, ttsAlign, film: clean, factCheck: true });
      const pending = stream.next();
      await cueStarted;
      expect(ttsAlign).toHaveBeenCalledWith([block, tail], expect.anything());
      release(JSON.stringify([{ beat: 0, verdict: "unsupported" }, { beat: 1, verdict: "supported" }]));
      const { value } = await pending;
      expect(value).toMatchObject({ type: "scene", film: { timing: { says: [shelf, tail] } } });
      expect(ttsAlign).toHaveBeenCalledWith([shelf, tail], expect.anything());
      expect(complete.mock.calls.filter(([prompt]) => kind(prompt) === "motion")).toHaveLength(2);
      await stream.return();
    } finally {
      setKnob("gen.speculativeFilm", undefined);
      setDevOn(false);
    }
  });

  it("goes on from what was saved without asking again for scripts, drawings or finished scenes", async () => {
    const first = provider();
    let run: FilmRun | undefined;
    const base = { sectionMarkdown: "The block rests. The shelf moves.", ttsAlign, film: clean };
    const events = await collect(streamVideo({ ...base, provider: first, onRun: r => { run = structuredClone(r); } }));
    const [one] = events.flatMap(e => e.type === "scene" ? [e] : []);
    expect(run).toMatchObject({ plan: ["one", "two"], scripts: [{ art }, { art }] });
    const end = { id: "end1", afterScene: 1, kind: "mcq" as const, prompt: "Why?", choices: ["a", "b"], answer: "a", explanation: "a", source: "generated" as const };
    const second = provider();
    ttsAlign.mockClear();
    const onScene = vi.fn(async (e: PipelineEvent) => e);
    const resumed = await collect(streamVideo({ ...base, provider: second, onScene, resume: { run, finished: new Map([[0, one]]), checkpoints: [end] } }));
    expect(resumed.map(e => e.type === "scene" && e.sceneId)).toEqual(["scene-1", "scene-2", false]);
    expect(resumed[0]).toBe(one);
    expect(second.calls).toEqual(["motion"]);
    expect(ttsAlign).toHaveBeenCalledTimes(1);
    expect(onScene.mock.calls).toHaveLength(1); // the finished one is not saved again
    // Only the script that is missing is written.
    const third = provider();
    await collect(streamVideo({ ...base, provider: third, resume: { run: { ...run!, scripts: [run!.scripts[0], null] }, finished: new Map([[0, one]]), checkpoints: [end] } }));
    expect(third.calls.filter(k => k === "script" || k === "art")).toEqual(["script", "art"]);
  });

  it("asks each scene's planned question with that scene, and not again when it goes on later", async () => {
    const q = { prompt: "Why does the block stay still?", choices: ["Nothing pushes it", "It is heavy", "It is cold"], answer: "Nothing pushes it", explanation: "Nothing pushes the block." };
    const p = provider(), judged: string[] = [];
    const complete: LLMProvider["complete"] = async (prompt, options) => {
      if (prompt.startsWith("Check the quiz of one scene")) { judged.push(prompt); return JSON.stringify([{ id: "s1q1", supported: true }, { id: "s2q1", supported: false }]); }
      const answer = await p.complete(prompt, options);
      return kind(prompt) === "script" ? JSON.stringify({ ...JSON.parse(answer), title: "A still block.", quiz: [q] }) : answer;
    };
    let run: FilmRun | undefined;
    const base = { sectionMarkdown: "The block rests. The shelf moves.", ttsAlign, film: clean };
    const events = await collect(streamVideo({ ...base, provider: { complete }, onRun: r => { run = structuredClone(r); } }));
    const asked = events.flatMap(e => e.type === "checkpoints" ? [e.items.map(c => c.id)] : []);
    expect(asked[asked.length - 1]).toEqual(["s1q1"]); // the second scene's was refused
    expect(judged).toHaveLength(2);
    const [one] = events.flatMap(e => e.type === "scene" ? [e] : []);
    expect(one.film?.title).toBe("A still block");
    const saved = events.flatMap(e => e.type === "checkpoints" ? e.items : []).slice(0, 1);
    const again = await collect(streamVideo({ ...base, provider: { complete }, resume: { run, finished: new Map([[0, one]]), checkpoints: saved } }));
    expect(judged).toHaveLength(3); // only the scene that was still missing
    expect(again.flatMap(e => e.type === "checkpoints" ? [e.items.map(c => c.id)] : []).pop()).toEqual(["s1q1"]);
  });

  it("gives a scene's questions as soon as they are checked, before the next scene and before the end set", async () => {
    const q = { prompt: "Why does the block stay still?", choices: ["Nothing pushes it", "It is heavy", "It is cold"], answer: "Nothing pushes it", explanation: "Nothing pushes the block." };
    const p = provider(), gate = () => { let open = () => {}; const wait = new Promise<void>(resolve => { open = resolve; }); return { open, wait }; };
    const check = [gate(), gate()], second = gate(), end = gate();
    let judged = 0;
    const complete: LLMProvider["complete"] = async (prompt, options) => {
      if (prompt.startsWith("Check the quiz of one scene")) { const n = judged++; await check[n].wait; return JSON.stringify([{ id: `s${n + 1}q1`, supported: true }]); }
      if (kind(prompt) === "script" && prompt.includes("Write scene 2")) await second.wait;
      if (!["script", "art", "motion"].includes(kind(prompt))) await end.wait;
      const answer = await p.complete(prompt, options);
      return kind(prompt) === "script" ? JSON.stringify({ ...JSON.parse(answer), quiz: [q] }) : answer;
    };
    const seen: string[] = [];
    for await (const e of streamVideo({ sectionMarkdown: "The block rests. The shelf moves.", provider: { complete }, ttsAlign, film: clean })) {
      seen.push(e.type === "checkpoints" ? e.items.map(c => c.id).join() : e.type === "scene" ? e.sceneId : e.type);
      // Each gate opens only after the step before it was delivered: a wrong wait hangs here.
      if (seen.length === 1) check[0].open();
      if (seen.length === 2) second.open();
      if (seen.length === 3) check[1].open();
      if (seen.length === 4) end.open();
    }
    expect(seen).toEqual(["scene-1", "s1q1", "scene-2", "s1q1,s2q1", "s1q1,s2q1"]);
  });

  it("a scene whose script fails keeps its number, so the ones after it are not renumbered", async () => {
    const p = provider();
    const complete: LLMProvider["complete"] = async prompt => {
      if (kind(prompt) === "script" && !prompt.includes("Write scene ")) return script(says, { plan: ["one", "two", "three"] });
      if (kind(prompt) === "script" && prompt.includes("Write scene 2")) throw new Error("no answer");
      return p.complete(prompt.replace("Write scene 3", "Write scene 2"));
    };
    const events = await collect(streamVideo({ sectionMarkdown: "The block rests. The shelf moves.", provider: { complete }, ttsAlign, film: clean }));
    expect(events.filter(e => e.type !== "checkpoints")).toMatchObject([{ type: "scene", sceneId: "scene-1" }, { type: "error", sceneId: "scene-2", scope: "scene" }, { type: "scene", sceneId: "scene-3" }]);
  });

  it("ends with the reason when nothing can go on, even where a failure is normally let pass", async () => {
    const p = provider({ review: () => { throw new Blocked("limit"); } });
    await expect(collect(streamVideo({ sectionMarkdown: "The block rests.", provider: p, ttsAlign, film: { ...clean, frames: async () => "png" } }))).rejects.toThrow("limit");
    const disk = streamVideo({ sectionMarkdown: "The block rests.", provider: provider(), ttsAlign, film: clean, onScene: async () => { throw new Blocked("disk"); } });
    await expect(collect(disk)).rejects.toThrow("disk");
  });

  it("looks at real frames from the second scene on", async () => {
    const p = provider({ review: () => "OK" });
    await collect(streamVideo({ sectionMarkdown: "The block rests.", provider: p, ttsAlign, film: { ...clean, frames: async () => "png" } }));
    expect(p.calls.filter(k => k === "review")).toHaveLength(1);
  });
});

it("draws planned pieces side by side and asks again when one call hangs", async () => {
  const drawings = ["one", "two", "three", "four"].map(id => ({ id, what: id, parts: [], layout: { width: 100, height: 100, spots: {} } }));
  const svg = (id: string) => `<svg id="${id}" viewBox="0 0 100 100"><rect x="0" y="0" width="100" height="100" fill="#F5F5F4"/></svg>`;
  let hung = false;
  const complete = vi.fn(async (prompt: string) => {
    const ids = prompt.match(/Draw only: (.*)\./)![1].split(", ");
    if (ids.includes("two") && !hung) { hung = true; throw new Error("claude timed out"); }
    return [...new Set([...ids, "three"])].map(svg).join("\n"); // a stray piece that another call draws
  });
  const art = await generateFilmArt({ drawings: drawings as never, beats: [], provider: { complete } });
  expect([...art.matchAll(/<svg id="(\w+)"/g)].map(m => m[1])).toEqual(["one", "four", "two", "three"]);
  expect(complete).toHaveBeenCalledTimes(4);
});
