// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { devlog } from "../devlog";
vi.mock("../devlog", () => ({ devlog: vi.fn() }));

import type { LLMProvider } from "../llm/provider";
import { applyEventsAt } from "@motion/stage/scene";
import { streamVideo, writingWindows, type PipelineEvent, type Progress } from "./streamVideo";

afterEach(() => vi.useRealTimers());

type Beat = { say: string; visualIntent: string };
const sizeOf = (i: number) => (i === 0 ? 3 : 4); // chunkBeats(beats, 4, 3): first scene 3 beats, then 4
const startOf = (i: number) => (i === 0 ? 0 : 3 + 4 * (i - 1));
const sceneEvents = (events: PipelineEvent[]) => events.filter((e): e is Extract<PipelineEvent, { type: "scene" | "error" }> => e.type !== "checkpoints");

/** A valid template answer for the beats in a scene prompt; the first beat is a computed array with a swap op. */
const answerFor = (group: { say: string }[], extra: (k: number) => object = () => ({})) => JSON.stringify({ beats: group.map(({ say }, k) => ({ say, ...(k === 0
  ? { template: "array", variant: "default", data: { values: [2, 1], ops: [{ op: "swap", args: [0, 1], at: "grows" }] } }
  : k % 2 ? { template: "callout", variant: "box", data: { text: "Key idea" } }
  : { template: "list", variant: "column", data: { items: [{ text: "One" }, { text: "Two" }] } }), ...extra(k) })) });
const groupOf = (prompt: string) => JSON.parse(prompt.split("Narration beats (JSON):\n")[1].split("\n")[0]) as { say: string }[];

/** Like the sidecar: each segment is synthesized alone (0.5 s per word + 0.5 s), joined by GAP s of silence. */
const GAP = 0.45;
function fakeTts(segments: string[], wavPath: string) {
  const words: { word: string; start: number; end: number }[] = [], spans: { start: number; end: number }[] = [];
  let t = 0;
  segments.forEach((seg, k) => {
    if (k) t += GAP;
    const parts = seg.split(" ");
    parts.forEach((word, j) => words.push({ word, start: t + 0.25 + j * 0.5, end: t + 0.65 + j * 0.5 }));
    spans.push({ start: t, end: t + parts.length * 0.5 + 0.5 });
    t = spans[k].end;
  });
  return { wavPath, sec: t, words, segments: spans };
}

function setup(count = 4, dslMs = (_i: number) => 200) {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  const total = startOf(count - 1) + sizeOf(count - 1);
  const beats: Beat[] = Array.from({ length: total }, (_, i) => ({ say: `Scene${String.fromCharCode(65 + Math.floor(i / 26), 65 + i % 26)} grows.`, visualIntent: "Grow an array" }));
  const trace: { stage: string; i: number; start: number; end: number }[] = [];
  const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
  const sceneIndex = (say: string) => { const k = beats.findIndex(b => b.say === say); return k < 3 ? 0 : 1 + Math.floor((k - 3) / 4); };
  // Routed by prompt content: script, checkpoints, then one template answer per scene group.
  const provider: LLMProvider = { complete: vi.fn(async (prompt: string) => {
    if (prompt.includes("Rewrite the textbook section")) {
      await sleep(20);
      return prompt.includes("PART 1:") ? JSON.stringify({ outline: "Continue growing arrays.", beats: beats.slice(0, 3) }) : JSON.stringify(beats.slice(3));
    }
    if (prompt.startsWith("Write checkpoint questions")) return "[]";
    const group = groupOf(prompt);
    const i = sceneIndex(group[0].say);
    const entry = { stage: "dsl", i, start: Date.now(), end: 0 };
    trace.push(entry);
    await sleep(dslMs(i));
    entry.end = Date.now();
    return answerFor(group);
  }) };
  const ttsAlign = vi.fn(async (segments: string[], o?: { sceneId: string }) => {
    const i = Number(o?.sceneId.replace("scene-", "")) - 1;
    const entry = { stage: "tts", i, start: Date.now(), end: 0 };
    trace.push(entry);
    await sleep(100 + i * 20);
    entry.end = Date.now();
    return fakeTts(segments, `/tmp/${i}.wav`);
  });
  const options = { sectionMarkdown: "Arrays grow.", provider, ttsAlign, clock: { now: () => Date.now() } };
  return { beats, trace, provider, ttsAlign, options };
}

async function collect(stream: AsyncIterable<PipelineEvent>) {
  const events: PipelineEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

it("beats playback time with fake latencies and overlaps TTS with the preceding DSL", async () => {
  const { options, trace } = setup(6);
  const stream = streamVideo(options);
  const events = collect(stream);
  await vi.runAllTimersAsync();
  const all = await events;
  const results = sceneEvents(all);
  expect(results).toHaveLength(6);
  expect(all.filter(e => e.type === "checkpoints")).toHaveLength(1);
  for (const [n, event] of results.entries()) {
    expect(event.type).toBe("scene");
    if (event.type === "scene") {
      expect(event.generationMs).toBeGreaterThanOrEqual(200);
      if (n === 0) expect(event.generationMs).toBe(200); // 100ms speech entirely inside 200ms drawing
      expect(event.scene.beats).toHaveLength(sizeOf(n));
      expect(event.timeline.events.filter(e => e.verb === "say")).toHaveLength(sizeOf(n));
      // one wav: per beat 2 words + 0.5 s, plus the sidecar's gap between beats; no extra compiler pauses
      expect(event.timeline.totalSec).toBeCloseTo(sizeOf(n) * (2 * 0.5 + 0.5) + (sizeOf(n) - 1) * GAP, 5);
      expect(event.scene.scene).toBe(event.sceneId);
      expect(event.scene.objects[0].id).toBe("arr");
      expect(event.generationMs).toBeLessThan(event.timeline.totalSec * 1000);
      expect(event.timeline.events.find(e => e.verb === "create")?.start).toBe(0);
      expect(event.timeline.events.filter(e => e.verb === "move")).toHaveLength(2);
      expect(event.timeline.events.some(e => e.verb === "op")).toBe(false);
    }
  }
  const speech = trace.filter(e => e.stage === "tts");
  expect(speech.every((e, i) => !i || e.start >= speech[i - 1].end)).toBe(true);
  const firstDsl = trace.find(e => e.stage === "dsl" && e.i === 0)!;
  const nextTts = trace.find(e => e.stage === "tts" && e.i === 1)!;
  expect(Math.max(firstDsl.start, nextTts.start)).toBeLessThan(Math.min(firstDsl.end, nextTts.end));
  expect(stream.status()).toBe("done");
});

it("yields in script order even when later scenes complete first", async () => {
  const { options, trace } = setup(3, i => i === 0 ? 500 : 10);
  const events = collect(streamVideo(options));
  await vi.runAllTimersAsync();
  expect(trace.filter(e => e.stage === "dsl").sort((a, b) => a.end - b.end)[0].i).toBe(1);
  expect(sceneEvents(await events).map(e => e.sceneId)).toEqual(["scene-1", "scene-2", "scene-3"]);
});

it("yields as soon as a scene is ready, bounds prefetch to the lookahead window, and reports starvation", async () => {
  const { options, ttsAlign } = setup(8);
  const stream = streamVideo(options);
  expect(stream.status()).toBe("idle");
  const first = stream.next();
  expect(stream.status()).toBe("buffering");
  expect(stream.bufferedAhead()).toBe(0);
  await vi.runAllTimersAsync();
  expect((await first).value).toMatchObject({ type: "scene", sceneId: "scene-1" });
  expect(ttsAlign).toHaveBeenCalledTimes(5); // scene 1 plus lookahead 3 after the cursor
  expect(stream.bufferedAhead()).toBe(4);
  expect(stream.status()).toBe("ready");
  await stream.return();
  expect(stream.status()).toBe("done");
});

it("does not release a scene only after its successor: the first scene is yielded while the second is still slow", async () => {
  const { options } = setup(3, i => i === 0 ? 10 : 5000);
  const stream = streamVideo(options);
  const first = stream.next();
  await vi.advanceTimersByTimeAsync(300);
  expect((await first).value).toMatchObject({ sceneId: "scene-1" });
  await stream.return();
});

it("a slow scene N does not block generation of N+1..N+3, and output stays in order", async () => {
  const { options, trace } = setup(8, i => i === 0 ? 5000 : 10);
  const events = collect(streamVideo(options));
  await vi.advanceTimersByTimeAsync(1000);
  const started = new Set(trace.filter(e => e.stage === "dsl").map(e => e.i));
  expect([...started].sort()).toEqual([0, 1, 2, 3]); // N+1..N+3 ran while N was stuck; N+4 is outside the window
  expect(trace.filter(e => e.stage === "dsl" && e.i > 0).every(e => e.end > 0)).toBe(true);
  await vi.runAllTimersAsync();
  expect(sceneEvents(await events).map(e => e.sceneId)).toEqual(Array.from({ length: 8 }, (_, i) => `scene-${i + 1}`));
});

it("passes section figures to the scene and checkpoint prompts", async () => {
  const { options, provider } = setup(1);
  const events = collect(streamVideo({ ...options, figures: [{ id: "figure-1", caption: "A datapath", src: "asset://dp.png" }] }));
  await vi.runAllTimersAsync();
  await events;
  const prompts = vi.mocked(provider.complete).mock.calls.map(c => c[0]);
  expect(prompts.filter(p => p.includes("asset://dp.png") && !p.startsWith("Write checkpoint questions"))).toHaveLength(1);
  expect(prompts.filter(p => p.includes("asset://dp.png") && p.startsWith("Write checkpoint questions"))).toHaveLength(1);
});

it("passes the detail level to the script prompt (standard by default)", async () => {
  for (const [detail, needle] of [[undefined, "Detail level: Standard"], ["complete", "Detail level: Complete"]] as const) {
    const { options, provider } = setup(1);
    const events = collect(streamVideo({ ...options, detail }));
    await vi.runAllTimersAsync();
    await events;
    expect(vi.mocked(provider.complete).mock.calls[0][0]).toContain(needle);
  }
});

it("supports a single worker while retaining lookahead", async () => {
  const { options, trace } = setup(3);
  const events = collect(streamVideo({ ...options, concurrency: 1 }));
  await vi.runAllTimersAsync();
  expect(sceneEvents(await events)).toHaveLength(3);
  for (let i = 1; i < 3; i++) {
    const previous = trace.filter(e => e.i === i - 1), next = trace.filter(e => e.i === i);
    expect(Math.min(...next.map(e => e.start))).toBeGreaterThanOrEqual(Math.max(...previous.map(e => e.end)));
  }
});

it("retries TTS once, emits an ordered error, and continues", async () => {
  const { options, ttsAlign } = setup(3);
  ttsAlign.mockImplementationOnce(async () => { throw new Error("tts offline"); });
  ttsAlign.mockImplementationOnce(async () => { throw new Error("tts offline"); });
  const events = collect(streamVideo({ ...options, concurrency: 1 }));
  await vi.runAllTimersAsync();
  const results = await events;
  expect(sceneEvents(results).map(e => e.type)).toEqual(["error", "scene", "scene"]);
  expect(results[0]).toMatchObject({ sceneId: "scene-1", error: expect.any(Error) });
  expect(ttsAlign).toHaveBeenCalledTimes(4);
});

it("caps invalid DSL at one design and one repair call", async () => {
  const { options, provider } = setup(1);
  const base = vi.mocked(provider.complete).getMockImplementation()!;
  vi.mocked(provider.complete).mockImplementation(async (p, o) => p.includes("motion designer") ? "{}" : base(p, o));
  const events = collect(streamVideo(options));
  await vi.runAllTimersAsync();
  expect((await events)[0].type).toBe("error");
  expect(provider.complete).toHaveBeenCalledTimes(5); // two script parts + checkpoints + scene + repair
});

it("retries and recovers from a transient DSL transport error", async () => {
  const { options, provider } = setup(1);
  const base = vi.mocked(provider.complete).getMockImplementation()!;
  let failed = false;
  vi.mocked(provider.complete).mockImplementation(async (p, o) => {
    if (p.includes("motion designer") && !failed) { failed = true; throw new Error("offline"); }
    return base(p, o);
  });
  const events = collect(streamVideo(options));
  await vi.runAllTimersAsync();
  expect((await events)[0].type).toBe("scene");
  expect(provider.complete).toHaveBeenCalledTimes(5); // two script parts + checkpoints + failed scene + scene
});

it("converts math before synthesis and rejects rewritten narration", async () => {
  const { options, provider, ttsAlign, beats } = setup(1);
  beats[0].say = "x^2 grows.";
  const base = vi.mocked(provider.complete).getMockImplementation()!;
  vi.mocked(provider.complete).mockImplementation(async (p, o) => !p.includes("motion designer") ? base(p, o)
    : JSON.stringify({ beats: groupOf(p).map(() => ({ say: "A different script.", template: "callout", variant: "box", data: { text: "x" } })) }));
  const events = collect(streamVideo(options));
  await vi.runAllTimersAsync();
  expect(ttsAlign.mock.calls.map(call => call[0][0])).toEqual(["x squared grows."]); // audio is reused across the DSL retry
  expect((await events)[0]).toMatchObject({ type: "error", error: expect.objectContaining({ message: expect.stringMatching(/narration/i) }) });
});

it("compiles math anchors against the expanded spoken words", async () => {
  const { options, beats, ttsAlign } = setup(1);
  beats[0].say = "x^2 grows.";
  const events = collect(streamVideo(options));
  await vi.runAllTimersAsync();
  const [event] = await events;
  expect(ttsAlign.mock.calls[0][0].slice(0, 2)).toEqual(["x squared grows.", "SceneAB grows."]); // one segment per beat
  expect(event.type).toBe("scene");
  if (event.type === "scene") {
    expect(event.scene.beats[0]).toMatchObject({ say: "x squared grows." });
    expect(event.timeline.events.find(e => e.verb === "move")?.start).toBeGreaterThanOrEqual(0.25 + 0.5); // swap anchored on "grows" (second spoken word of the beat)
  }
});

it("rejects invalid alignment without repeating concurrent design", async () => {
  const { options, provider, ttsAlign } = setup(1);
  ttsAlign.mockResolvedValue({ wavPath: "/tmp/a.wav", sec: 1, words: [{ word: "bad", start: -1, end: 3 }], segments: [{ start: 0, end: 1 }] });
  const events = collect(streamVideo(options));
  await vi.runAllTimersAsync();
  expect((await events)[0].type).toBe("error");
  expect(ttsAlign).toHaveBeenCalledTimes(2);
  expect(provider.complete).toHaveBeenCalledTimes(3); // two script parts + one concurrent design. Nothing reached the quiz.
});

it("rejects alignment whose segments do not match the beats", async () => {
  const { options, provider, ttsAlign } = setup(1);
  ttsAlign.mockImplementation(async segments => ({ ...fakeTts(segments, "/tmp/a.wav"), segments: [{ start: 0, end: 1 }] }));
  const events = collect(streamVideo(options));
  await vi.runAllTimersAsync();
  expect((await events)[0]).toMatchObject({ type: "error", error: expect.objectContaining({ message: expect.stringMatching(/segments/) }) });
  expect(provider.complete).toHaveBeenCalledTimes(3);
});

it.each([0.0004, 0.0006])("handles a rounded sidecar endpoint %s seconds past the WAV", async excess => {
  const { options, ttsAlign } = setup(1);
  ttsAlign.mockImplementation(async segments => {
    const audio = fakeTts(segments, "/tmp/a.wav");
    audio.words[audio.words.length - 1].end = audio.sec;
    return { ...audio, sec: audio.sec - excess };
  });
  const events = collect(streamVideo(options));
  await vi.runAllTimersAsync();
  const [event] = await events;
  if (excess > .0005) {
    expect(event.type).toBe("error");
    return;
  }
  expect(ttsAlign).toHaveBeenCalledTimes(1);
  if (event.type !== "scene") throw new Error("expected a scene");
  const audio = await ttsAlign.mock.results[0].value as ReturnType<typeof fakeTts>;
  expect(event.timeline.totalSec).toBeCloseTo(audio.sec, 9);
  expect(Math.max(...event.timeline.events.map(e => e.anchorEnd ?? 0))).toBeCloseTo(audio.sec, 9);
});

it("cuts beats at the returned segment starts, so each beat clip ends with its pause on the single wav clock", async () => {
  const { options, ttsAlign } = setup(1);
  const events = collect(streamVideo(options));
  await vi.runAllTimersAsync();
  const [event] = await events;
  if (event.type !== "scene") throw new Error("expected a scene");
  const audio = await ttsAlign.mock.results[0].value as ReturnType<typeof fakeTts>;
  const says = event.timeline.events.filter(e => e.verb === "say");
  expect(says.map(e => e.start)).toEqual(audio.segments.map((s, b) => b === 0 ? 0 : s.start));
  expect(says.map(e => e.end)).toEqual([...audio.segments.slice(1).map(s => s.start), audio.sec]);
  expect(event.timeline.totalSec).toBeCloseTo(audio.sec, 9);
  expect(event.timeline.insertedSilences).toEqual([]);
});

it("aborts promptly even if a dependency ignores cancellation", async () => {
  const { options, provider, ttsAlign } = setup();
  const controller = new AbortController();
  const stream = streamVideo({ ...options, signal: controller.signal });
  const pending = stream.next();
  const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
  await vi.advanceTimersByTimeAsync(30);
  controller.abort();
  await rejected;
  await vi.runAllTimersAsync();
  expect(stream.status()).toBe("aborted");
  expect(ttsAlign).toHaveBeenCalledTimes(1);
  expect(provider.complete).toHaveBeenCalledTimes(3); // opening, continuation and concurrent design
  expect(vi.mocked(provider.complete).mock.calls[0][1]?.signal?.aborted).toBe(true);
});

it("discards queued speech on abort even when the active sidecar call hangs", async () => {
  const { options, ttsAlign, trace } = setup(3);
  ttsAlign.mockImplementationOnce(() => new Promise(() => {}));
  const controller = new AbortController();
  const stream = streamVideo({ ...options, signal: controller.signal });
  const rejected = expect(stream.next()).rejects.toMatchObject({ name: "AbortError" });
  await vi.advanceTimersByTimeAsync(100);
  expect(trace.filter(e => e.stage === "dsl")).toHaveLength(3);
  controller.abort();
  await rejected;
  await vi.runAllTimersAsync();
  expect(ttsAlign).toHaveBeenCalledTimes(1);
});

it("does no work for a pre-aborted signal", async () => {
  const { options, provider } = setup();
  const controller = new AbortController();
  controller.abort();
  await expect(streamVideo({ ...options, signal: controller.signal }).next()).rejects.toMatchObject({ name: "AbortError" });
  expect(provider.complete).not.toHaveBeenCalled();
});

it("rejects an invalid script before TTS", async () => {
  const { options, provider, ttsAlign } = setup();
  vi.mocked(provider.complete).mockResolvedValue("[]");
  await expect(streamVideo(options).next()).rejects.toThrow(/script/i);
  expect(provider.complete).toHaveBeenCalledTimes(2); // two script attempts
  expect(ttsAlign).not.toHaveBeenCalled();
});

it.each([0, -1, 1.5, Infinity])("rejects invalid concurrency %s", concurrency => {
  const { options } = setup();
  expect(() => streamVideo({ ...options, concurrency })).toThrow(/concurrency/i);
});

it.each([0, 1, 2, 3, 4, -1])("drains five scenes with a twice-failed scene at %s across completion orders", async failed => {
  const { options, ttsAlign, beats } = setup(5, i => i % 2 ? 500 : 1);
  const synthesize = ttsAlign.getMockImplementation()!;
  ttsAlign.mockImplementation(async (segments, o) => {
    if (failed >= 0 && segments[0] === beats[startOf(failed)].say) throw new Error("tts offline");
    return synthesize(segments, o);
  });
  for (const concurrency of [1, 2, 3]) {
    let results: PipelineEvent[] | undefined;
    const pending = collect(streamVideo({ ...options, concurrency })).then(events => { results = events; });
    await vi.runAllTimersAsync();
    // Assert before awaiting: an idle unresolved promise fails without a real-time timeout.
    expect(sceneEvents(results ?? []).map(e => e.sceneId)).toEqual(["scene-1", "scene-2", "scene-3", "scene-4", "scene-5"]);
    expect(sceneEvents(results ?? []).map(e => e.type)).toEqual(Array.from({ length: 5 }, (_, i) => i === failed ? "error" : "scene"));
    await pending;
  }
});

it("resumes a paused consumer after an error with no work outstanding", async () => {
  const { options, ttsAlign, beats } = setup(5, i => i === 0 ? 500 : 1);
  const synthesize = ttsAlign.getMockImplementation()!;
  ttsAlign.mockImplementation(async (segments, o) => {
    if (segments[0] === beats[startOf(1)].say) throw new Error("tts offline");
    return synthesize(segments, o);
  });
  const stream = streamVideo(options);
  const first = stream.next();
  await vi.runAllTimersAsync();
  expect((await first).value).toMatchObject({ type: "scene", sceneId: "scene-1" });
  const rest = collect(stream).then(sceneEvents);
  let done = false;
  void rest.then(() => { done = true; });
  await vi.runAllTimersAsync();
  expect(done).toBe(true);
  expect((await rest).map(e => e.type)).toEqual(["error", "scene", "scene", "scene"]);
});

it("reports real progress: script, then narration and animation per scene, then ready, with scene totals", async () => {
  const { options } = setup(2);
  const progress: Progress[] = [];
  const events = collect(streamVideo({ ...options, concurrency: 1, onProgress: p => progress.push({ ...p }) }));
  await vi.runAllTimersAsync();
  await events;
  expect(progress[0]).toMatchObject({ step: "script", scene: 0, scenesReady: 0, scenesTotal: 0 });
  const steps0 = progress.filter(p => p.scene === 0).map(p => p.step);
  expect(steps0).toEqual(["script", "narration", "animation", "ready"]);
  expect(progress.filter(p => p.scene === 1).map(p => p.step)).toEqual(["narration", "animation", "ready"]);
  const last = progress[progress.length - 1];
  expect(last).toMatchObject({ step: "ready", scene: 1, scenesReady: 2, scenesTotal: 2 });
  expect(last.beats).toHaveLength(7);
});

it("fills gif src from an injected gifSearch", async () => {
  const { options, provider } = setup(1);
  const base = vi.mocked(provider.complete).getMockImplementation()!;
  vi.mocked(provider.complete).mockImplementation(async (p, o) => {
    if (!p.includes("motion designer")) return base(p, o);
    return answerFor(groupOf(p), k => k === 1 ? { template: "gif", variant: "center", data: { query: "mind blown", caption: "wow" } } : {});
  });
  const gifSearch = vi.fn(async (q: string) => `https://gifs.test/${encodeURIComponent(q)}.gif`);
  const events = collect(streamVideo({ ...options, gifSearch }));
  await vi.runAllTimersAsync();
  const [event] = await events;
  expect(event.type).toBe("scene");
  if (event.type !== "scene") return;
  expect(gifSearch).toHaveBeenCalledWith("mind blown", expect.any(AbortSignal));
  expect(event.scene.objects.find(o => o.type === "gif")).toMatchObject({ src: "https://gifs.test/mind%20blown.gif" });
});

it("emits checkpoints exactly once from the side call, and an invalid answer yields none", async () => {
  const good = JSON.stringify([{ afterScene: 5, kind: "mcq", prompt: "Q?", choices: ["a", "b"], answer: "a", explanation: "Because.", source: "generated", cite: "[p1]" }, { bad: true }]);
  for (const answer of [good, "not json"]) {
    const { options, provider } = setup(2);
    const base = vi.mocked(provider.complete).getMockImplementation()!;
    vi.mocked(provider.complete).mockImplementation(async (p, o) => p.startsWith("Write checkpoint questions") ? answer : p.startsWith("Check checkpoint grounding") ? JSON.stringify([{ id: "cp1", supported: true }]) : base(p, o));
    const events = collect(streamVideo({ ...options, exercises: [{ id: "e1", markdown: "Do a thing" }] }));
    await vi.runAllTimersAsync();
    const all = await events;
    const cps = all.filter((e): e is Extract<PipelineEvent, { type: "checkpoints" }> => e.type === "checkpoints");
    expect(cps).toHaveLength(1);
    expect(sceneEvents(all)).toHaveLength(2);
    if (answer === good) expect(cps[0].items).toMatchObject([{ id: "cp1", afterScene: 1, source: "generated" }]); // clamped to the last scene
    else expect(cps[0].items).toEqual([]);
    const prompts = vi.mocked(provider.complete).mock.calls.filter(c => c[0].startsWith("Write checkpoint questions"));
    expect(prompts).toHaveLength(1);
    expect(prompts[0][0]).toContain("SceneAA grows. SceneAB grows. SceneAC grows.");
    expect(prompts[0][0]).not.toContain('What was actually said in each scene (JSON): ["Grow an array"');
  }
});

// Textbook follow-along (docs/textbook-follow.md).
it("attaches each beat's passage boxes to its scene; unknown ids are dropped; no passages → no field", async () => {
  const { options, beats } = setup(2);
  const box = (page: number) => ({ page, bbox: [0, page / 10, 1, page / 10 + 0.05] as [number, number, number, number] });
  const passages = [{ id: "p1", markdown: "Arrays grow.", boxes: [box(1)] }, { id: "p2", markdown: "Then shrink.", boxes: [box(2), box(3)] }];
  const tagged = beats.map((b, i) => ({ ...b, passages: i === 0 ? ["p1"] : i === 1 ? ["p2", "p404"] : i === 3 ? ["p1", "p2"] : [] }));
  options.provider.complete = vi.fn(async (prompt: string) => {
    if (prompt.includes("Rewrite the textbook section")) return prompt.includes("PART 1:") ? JSON.stringify({ outline: "Continue.", beats: tagged.slice(0, 3) }) : JSON.stringify(tagged.slice(3));
    if (prompt.startsWith("Write checkpoint questions")) return "[]";
    return answerFor(groupOf(prompt));
  });
  const events = collect(streamVideo({ ...options, passages }));
  await vi.runAllTimersAsync();
  const scenes = sceneEvents(await events).filter(e => e.type === "scene");
  expect(scenes.map(s => s.passages)).toEqual([
    [[box(1)], [box(2), box(3)], []],
    [[box(1), box(2), box(3)], [], [], []],
  ]);

  expect(scenes.map(s => s.passageIds)).toEqual([[["p1"], ["p2"], []], [["p1", "p2"], [], [], []]]);

  const plain = setup(2);
  const out = collect(streamVideo(plain.options));
  await vi.runAllTimersAsync();
  for (const s of sceneEvents(await out)) expect(s.type === "scene" && ("passages" in s || "passageIds" in s)).toBe(false);
});

it("stamps each beat with the source its passage cites", async () => {
  const { options, beats } = setup(2);
  const passages = [{ id: "a/p1", markdown: "Arrays grow.", boxes: [] }, { id: "b/p1", markdown: "Slides grow.", boxes: [] }];
  const tagged = beats.map((b, i) => ({ ...b, passages: [i % 2 ? "b/p1" : "a/p1"] }));
  options.provider.complete = vi.fn(async (prompt: string) => {
    if (prompt.includes("Rewrite the textbook section")) {
      expect(prompt).toContain("several sources");
      expect(prompt).toContain("[a/p1]");
      return prompt.includes("PART 1:") ? JSON.stringify({ outline: "Continue.", beats: tagged.slice(0, 3) }) : JSON.stringify(tagged.slice(3));
    }
    if (prompt.startsWith("Write checkpoint questions")) return "[]";
    return answerFor(groupOf(prompt));
  });
  const events = collect(streamVideo({ ...options, passages, sources: [{ id: "a", markdown: "Arrays grow." }, { id: "b", markdown: "Slides grow." }] }));
  await vi.runAllTimersAsync();
  const scenes = sceneEvents(await events).filter(e => e.type === "scene");
  expect(scenes.map(s => s.type === "scene" && s.sourceIds)).toEqual([["a", "b", "a"], ["b", "a", "b", "a"]]);
});

it("starts and yields scene 1 before the second script call resolves, then appends the rest in order", async () => {
  vi.mocked(devlog).mockClear();
  const { options, provider, beats, ttsAlign } = setup(2);
  const base = vi.mocked(provider.complete).getMockImplementation()!;
  let resolvePart2!: (answer: string) => void;
  const part2 = new Promise<string>(resolve => { resolvePart2 = resolve; });
  vi.mocked(provider.complete).mockImplementation((p, o) => p.includes("PART 2:") ? part2 : base(p, o));
  const stream = streamVideo(options);
  let first: IteratorResult<PipelineEvent> | undefined;
  const pending = stream.next().then(event => { first = event; });
  await vi.advanceTimersByTimeAsync(400);
  expect(first?.value).toMatchObject({ type: "scene", sceneId: "scene-1" });
  expect(ttsAlign).toHaveBeenCalledTimes(1);
  expect(vi.mocked(devlog).mock.calls.map(([msg]) => msg)).toEqual([
    "generation: script-part-1-start +0ms", "generation: script-part-1-ready +20ms",
    "generation: script-part-2-start +20ms", "generation: first-scene-ready +220ms",
  ]);
  expect(vi.mocked(provider.complete).mock.calls.some(([p]) => p.includes("PART 2:"))).toBe(true);
  await pending;
  resolvePart2(JSON.stringify(beats.slice(3)));
  const rest = collect(stream);
  await vi.runAllTimersAsync();
  expect(sceneEvents(await rest).map(e => e.sceneId)).toEqual(["scene-2"]);
  expect(ttsAlign.mock.calls[1][0]).toEqual(beats.slice(3).map(b => b.say));
});

it.each(["transport", "invalid", "join"])("keeps scene 1 playable when part 2 fails its %s checks", async failure => {
  const { options, provider, beats, ttsAlign } = setup(2);
  beats[0].say = "A heap is a tree.";
  const base = vi.mocked(provider.complete).getMockImplementation()!;
  vi.mocked(provider.complete).mockImplementation(async (p, o) => {
    if (!p.includes("PART 2:")) return base(p, o);
    if (failure === "transport") throw new Error("part 2 offline");
    return failure === "invalid" ? "not json" : JSON.stringify([{ say: "A heap means a tree.", visualIntent: "tree" }]);
  });
  const stream = streamVideo(options);
  const events = collect(stream);
  await vi.runAllTimersAsync();
  const all = await events;
  expect(sceneEvents(all)).toMatchObject([{ type: "scene", sceneId: "scene-1" }, { type: "error", sceneId: "scene-2" }]);
  expect(ttsAlign).toHaveBeenCalledTimes(1);
  expect(vi.mocked(provider.complete).mock.calls.filter(([p]) => p.includes("PART 2:"))).toHaveLength(2);
  expect(all.filter(e => e.type === "checkpoints")).toHaveLength(1);
  expect(stream.status()).toBe("done");
});

it("aborts while waiting for the continuation after scene 1 has played", async () => {
  const { options, provider } = setup(2);
  const base = vi.mocked(provider.complete).getMockImplementation()!;
  vi.mocked(provider.complete).mockImplementation((p, o) => p.includes("PART 2:") ? new Promise(() => {}) : base(p, o));
  const controller = new AbortController();
  const stream = streamVideo({ ...options, signal: controller.signal });
  const first = stream.next();
  await vi.advanceTimersByTimeAsync(400);
  expect((await first).value).toMatchObject({ type: "scene" });
  const next = stream.next();
  const rejected = expect(next).rejects.toMatchObject({ name: "AbortError" });
  controller.abort();
  await rejected;
  expect(stream.status()).toBe("aborted");
});

// Fact-check the opening beside TTS; later scenes check before synthesizing.
const withCheck = (base: ReturnType<typeof setup>, check: (prompt: string) => Promise<string>) => {
  const inner = base.provider;
  const provider: LLMProvider = { complete: vi.fn((prompt, opts) => prompt.startsWith("Fact-check") ? check(prompt) : inner.complete(prompt, opts)) };
  return { ...base, provider };
};

it("fact-check flag off: no fact-check calls, same scenes", async () => {
  const s = withCheck(setup(3), async () => { throw new Error("must not be called"); });
  const events = collect(streamVideo(s.options.sectionMarkdown ? { ...s.options, provider: s.provider } : s.options));
  await vi.runAllTimersAsync();
  expect(sceneEvents(await events).map(e => e.type)).toEqual(["scene", "scene", "scene"]);
  expect((s.provider.complete as ReturnType<typeof vi.fn>).mock.calls.some(c => String(c[0]).startsWith("Fact-check"))).toBe(false);
});

it("fact-check on: cancels scene 1 at eight seconds and checks later scenes before TTS", async () => {
  const s = withCheck(setup(3), prompt => {
    if (prompt.includes("SceneAA")) return new Promise<string>(() => {}); // scene 1's check never answers
    return Promise.resolve(JSON.stringify(prompt.includes("SceneAD") ? [{ beat: 0, verdict: "unsupported" }] : []));
  });
  const stream = streamVideo({ ...s.options, provider: s.provider, factCheck: true });
  const first = stream.next();
  let ready = false;
  void first.then(() => { ready = true; });
  await vi.advanceTimersByTimeAsync(8_000);
  expect(ready).toBe(false);
  await vi.advanceTimersByTimeAsync(300);
  expect((await first).value).toMatchObject({ type: "scene", sceneId: "scene-1", factCheck: "unchecked" });
  const openingCheck = vi.mocked(s.provider.complete).mock.calls.find(([p]) => p.startsWith("Fact-check") && p.includes("SceneAA"));
  expect(openingCheck?.[1]?.signal?.aborted).toBe(true);
  expect(devlog).toHaveBeenCalledWith(expect.stringContaining("scene 1: unchecked"));
  const rest = collect(stream);
  await vi.runAllTimersAsync();
  const [second] = sceneEvents(await rest);
  expect(second).toMatchObject({ type: "scene", sceneId: "scene-2" });
  if (second.type === "scene") expect(second.scene.beats).toHaveLength(3); // 4 beats, first one cut
  const scene2Tts = s.ttsAlign.mock.calls.filter(c => c[1]?.sceneId === "scene-2");
  expect(scene2Tts.map(c => c[0].length)).toEqual([3]);
  const prompt = vi.mocked(s.provider.complete).mock.calls.find(c => c[0].startsWith("Write checkpoint questions"))![0];
  expect(prompt).toContain("SceneAE grows. SceneAF grows. SceneAG grows.");
  expect(prompt).not.toContain("SceneAD grows.");
});

it("a first-failure scene is retried in the background: it plays, nothing is counted", async () => {
  const { options, ttsAlign } = setup(2);
  ttsAlign.mockImplementationOnce(async () => { throw new Error("tts blip"); });
  const stream = streamVideo({ ...options, concurrency: 1 });
  const events = collect(stream);
  await vi.runAllTimersAsync();
  expect(sceneEvents(await events).map(e => e.type)).toEqual(["scene", "scene"]);
  expect(stream.failedScenes()).toBe(0);
});

it("a twice-failed scene is counted, logged with its reason, and scoped 'scene'", async () => {
  const { options, ttsAlign } = setup(3);
  ttsAlign.mockImplementationOnce(async () => { throw new Error("tts offline"); });
  ttsAlign.mockImplementationOnce(async () => { throw new Error("tts offline"); });
  const stream = streamVideo({ ...options, concurrency: 1 });
  const events = collect(stream);
  await vi.runAllTimersAsync();
  expect(sceneEvents(await events)[0]).toMatchObject({ type: "error", scope: "scene", sceneId: "scene-1" });
  expect(stream.failedScenes()).toBe(1);
  expect(vi.mocked(devlog)).toHaveBeenCalledWith(expect.stringContaining("scene-1 skipped after retry (1 this session): tts offline"));
});

it("an ungrounded on-screen number fails closed (error event, never a scene)", async () => {
  const { options, provider } = setup(1);
  const base = vi.mocked(provider.complete).getMockImplementation()!;
  vi.mocked(provider.complete).mockImplementation(async (p, o) =>
    p.includes("motion designer") ? answerFor(groupOf(p), k => k === 1 ? { data: { text: "Costs 9999 steps" } } : {}) : base(p, o));
  const stream = streamVideo(options);
  const events = collect(stream);
  await vi.runAllTimersAsync();
  const results = sceneEvents(await events);
  expect(results.map(e => e.type)).toEqual(["error"]);
  expect(stream.failedScenes()).toBe(1);
});

// Scene 1 must apply a verdict even though its initial audio starts immediately.
it("applies a first-scene cut and keeps TTS aligned with the accepted beats", async () => {
  const s = withCheck(setup(2), async () => JSON.stringify([
    { beat: 0, verdict: "unsupported" }, { beat: 1, verdict: "supported" },
    { beat: 2, verdict: "supported" }, { beat: 3, verdict: "supported" },
  ]));
  const stream = streamVideo({ ...s.options, provider: s.provider, factCheck: true });
  const first = stream.next();
  await vi.advanceTimersByTimeAsync(1_000);
  expect((await first).value).toMatchObject({ type: "scene", factCheck: "checked", scene: { beats: [{ say: "SceneAB grows." }, { say: "SceneAC grows." }] } });
  expect(s.ttsAlign.mock.calls.filter(c => c[1]?.sceneId === "scene-1").map(c => c[0])).toEqual([
    ["SceneAA grows.", "SceneAB grows.", "SceneAC grows."], ["SceneAB grows.", "SceneAC grows."],
  ]);
  await stream.return();
});

it("puts corrected opening speech ahead of queued lookahead without overlapping the sidecar", async () => {
  const s = setup(3, () => 10);
  const provider: LLMProvider = { complete: async (prompt, opts) => {
    if (prompt.startsWith("These narration beats")) throw new Error("repair offline");
    if (!prompt.startsWith("Fact-check")) return s.provider.complete(prompt, opts);
    const opening = prompt.includes("SceneAA");
    if (opening) await new Promise(resolve => setTimeout(resolve, 50));
    return JSON.stringify([0, 1, 2, 3].map(beat => ({ beat, verdict: opening && beat === 0 ? "unsupported" : "supported" })));
  } };
  const events = collect(streamVideo({ ...s.options, provider, factCheck: true }));
  await vi.runAllTimersAsync();
  const [first] = sceneEvents(await events);
  const speech = s.trace.filter(e => e.stage === "tts");
  expect(speech.map(e => e.i)).toEqual([0, 0, 1, 2]);
  expect(speech.every((e, i) => !i || e.start >= speech[i - 1].end)).toBe(true);
  expect(first).toMatchObject({ type: "scene", generationMs: 200, factCheck: "checked",
    scene: { beats: [{ say: "SceneAB grows." }, { say: "SceneAC grows." }] } });
});

it.each(["supported", "unusable"])("marks a %s first-scene check and overlaps it with TTS", async kind => {
  const s = withCheck(setup(2), async () => {
    await new Promise(resolve => setTimeout(resolve, 150));
    return kind === "supported" ? JSON.stringify([0, 1, 2, 3].map(beat => ({ beat, verdict: "supported" }))) : "nope";
  });
  const stream = streamVideo({ ...s.options, provider: s.provider, factCheck: true });
  const first = stream.next();
  await vi.advanceTimersByTimeAsync(400);
  expect((await first).value).toMatchObject({ type: "scene", factCheck: kind === "supported" ? "checked" : "unchecked", generationMs: 350 });
  expect(s.ttsAlign.mock.calls.filter(c => c[1]?.sceneId === "scene-1")).toHaveLength(1);
  await stream.return();
});

it("synthesizes a later scene rewrite once, after the repair passes its check", async () => {
  const s = setup(2);
  const provider: LLMProvider = { complete: vi.fn(async (prompt, opts) => {
    if (prompt.startsWith("Fact-check")) return JSON.stringify([0, 1, 2, 3].map(beat => ({ beat, verdict: beat === 0 && prompt.includes("SceneAD") ? "unsupported" : "supported" })));
    if (prompt.startsWith("These narration beats")) return JSON.stringify({ 0: { say: "Arrays grow.", visualIntent: "Show an array" } });
    return s.provider.complete(prompt, opts);
  }) };
  const events = collect(streamVideo({ ...s.options, provider, factCheck: true }));
  await vi.runAllTimersAsync();
  expect(sceneEvents(await events)[1]).toMatchObject({ type: "scene", factCheck: "checked", scene: { beats: [{ say: "Arrays grow." }, {}, {}, {}] } });
  expect(s.ttsAlign.mock.calls.filter(c => c[1]?.sceneId === "scene-2").map(c => c[0])).toEqual([
    ["Arrays grow.", "SceneAE grows.", "SceneAF grows.", "SceneAG grows."],
  ]);
});

it("bounds a later hanging check at twenty seconds before starting TTS", async () => {
  const s = withCheck(setup(2), async prompt => prompt.includes("SceneAD") ? new Promise<string>(() => {}) : JSON.stringify([0, 1, 2].map(beat => ({ beat, verdict: "supported" }))));
  const stream = streamVideo({ ...s.options, provider: s.provider, factCheck: true });
  const first = stream.next();
  await vi.advanceTimersByTimeAsync(400);
  expect((await first).value).toMatchObject({ type: "scene", factCheck: "checked" });
  expect(s.ttsAlign.mock.calls.filter(c => c[1]?.sceneId === "scene-2")).toHaveLength(0);
  const second = stream.next();
  await vi.runAllTimersAsync();
  expect((await second).value).toMatchObject({ type: "scene", factCheck: "unchecked" });
  expect(s.ttsAlign.mock.calls.filter(c => c[1]?.sceneId === "scene-2")).toHaveLength(1);
  await stream.return();
});

it("co-authors a diagram over several lines, carries it through audio boundaries and responds to cues without a design call", async () => {
  const lines = [
    { say: "A request reaches the cache.", visualIntent: { template: "diagram", variant: "flow-h", data: {
      nodes: [{ id: "request", label: "Request", at: "request" }, { id: "cache", label: "Cache", at: "cache" },
        { id: "disk", label: "Disk", at: "disk" }], edges: [{ from: "request", to: "cache" }, { from: "cache", to: "disk" }],
    }, actions: [{ do: "camera", at: "cache", x: .6, zoom: 1.3 }] } },
    { say: "What if the data is missing?", visualIntent: { keep: true } },
    { say: "We read from disk instead.", visualIntent: { keep: true } },
    { say: "The slow part is the read.", visualIntent: { keep: true, pulse: "e_cache_disk", at: "read" } },
    { say: "Next time we can use the copy.", visualIntent: { keep: true, focus: "cache", at: "copy" } },
  ];
  const provider = { complete: vi.fn(async (prompt: string) => {
    if (prompt.startsWith("Write checkpoint")) return "[]";
    if (prompt.includes("PART 1:")) return JSON.stringify({ beats: lines.slice(0, 3), outline: "Discuss cost." });
    if (prompt.includes("PART 2:")) return JSON.stringify(lines.slice(3));
    return "{}";
  }) };
  const result = sceneEvents(await collect(streamVideo({ sectionMarkdown: "Caches hold data read from disk.", provider,
    lookahead: 0, ttsAlign: async segments => fakeTts(segments, "local.wav") })));
  expect(provider.complete.mock.calls.filter(([p]) => p.includes("motion designer"))).toHaveLength(0);
  const [first, next] = result;
  if (first.type !== "scene" || next.type !== "scene") throw new Error("missing scene");
  expect(first.timeline.events.find(e => e.target === "disk" && e.verb === "create")).toMatchObject({ beat: 2 });
  expect(first.timeline.events.some(e => e.verb === "transition")).toBe(false);
  const earlier = applyEventsAt(first.scene, first.timeline, first.timeline.totalSec);
  const replay = applyEventsAt(next.scene, next.timeline, 0);
  expect(earlier.camera).toMatchObject({ x: .6, zoom: 1.3 });
  expect(replay.camera).toEqual(earlier.camera);
  for (const id of ["cache", "disk", "request", "e_cache_disk"]) {
    const { x, y } = earlier.objects.get(id)!;
    expect(replay.objects.get(id)).toMatchObject({ x, y, visible: true, reveal: 1, opacity: 1 });
  }
  expect(next.timeline.events.find(e => e.verb === "pulse")).toMatchObject({ target: "e_cache_disk", beat: 0, start: 2.75 });
  expect(next.scene.beats).toHaveLength(2);
});

it("carries the result of a swap rather than replaying the original array", async () => {
  const beats = [
    { say: "Look at the pair.", visualIntent: { template: "array", data: { id: "pair", values: [4, 1], ops: [{ op: "swap", args: [0, 1], at: "swap" }] } } },
    { say: "The larger value comes first.", visualIntent: { keep: true } },
    { say: "Let's swap them.", visualIntent: { keep: true } },
    { say: "Now the smaller value comes first.", visualIntent: { keep: true, focus: "pair.slot[0]", at: "smaller" } },
  ];
  const provider = { complete: async (p: string) => p.includes("PART 1:") ? JSON.stringify({ beats: beats.slice(0, 3), outline: "Check." })
    : p.includes("PART 2:") ? JSON.stringify(beats.slice(3)) : "[]" };
  const result = sceneEvents(await collect(streamVideo({ sectionMarkdown: "Swap the pair 4 1.", provider,
    ttsAlign: async segments => fakeTts(segments, "local.wav") })));
  expect(result[1]).toMatchObject({ type: "scene", scene: { objects: [{ id: "pair", init: [1, 4] }] } });
});

it("delivers intermediate chunks without waiting for the final writing request", async () => {
  const passages = Array.from({ length: 24 }, (_, i) => ({ id: "p" + i, markdown: "trees ".repeat(120), boxes: [] }));
  const sectionMarkdown = passages.map(p => p.markdown).join("\n\n");
  const parts = writingWindows(sectionMarkdown, passages, "standard", false);
  expect(parts).toHaveLength(2);
  expect(parts.flatMap(p => p.passages)).toEqual(passages);
  expect(writingWindows(sectionMarkdown, passages, "standard", true)).toHaveLength(1);
  let finish!: (answer: string) => void;
  const stalled = new Promise<string>(resolve => { finish = resolve; });
  const line = (say: string) => ({ say, visualIntent: { template: "callout", data: { text: say } } });
  const provider = { complete: vi.fn(async (p: string) => {
    if (p.includes("PART 1:")) return JSON.stringify({ beats: ["Tree roots.", "Tree trunks.", "Tree branches."].map(line), outline: "Leaves." });
    if (p.includes("source portion 2 of 2")) return stalled;
    if (p.includes("PART 2:")) return JSON.stringify([line("Leaves grow.")]);
    return "[]";
  }) };
  const stream = streamVideo({ sectionMarkdown, passages, provider, ttsAlign: async segments => fakeTts(segments, "local.wav") });
  expect((await stream.next()).value).toMatchObject({ sceneId: "scene-1" });
  expect((await stream.next()).value).toMatchObject({ sceneId: "scene-2" });
  expect(provider.complete.mock.calls[0][0]).not.toContain("[p23]");
  finish(JSON.stringify([line("Leaves change.")]));
  expect(sceneEvents(await collect(stream)).map(e => e.sceneId)).toEqual(["scene-3"]);
});

it("treats an analogy as a breathing space and resumes the worked state when search fails", async () => {
  const lines = [
    { say: "Start with the pair.", visualIntent: { template: "array", data: { id: "pair", values: [4, 1] } } },
    { say: "Think of trading seats.", visualIntent: { template: "gif", data: { query: "trading seats" } } },
    { say: "Now swap them.", visualIntent: { keep: true, actions: [{ do: "op", op: "swap", target: "pair", args: [0, 1], at: "swap" }] } },
  ];
  const provider = { complete: vi.fn(async (p: string) => p.includes("PART 1:") ? JSON.stringify({ beats: lines, outline: "Done." }) : "[]") };
  const gifSearch = vi.fn(async () => null);
  const ttsAlign = vi.fn(async (segments: string[]) => fakeTts(segments, "local.wav"));
  const [event] = sceneEvents(await collect(streamVideo({ sectionMarkdown: "Swap 4 and 1.", provider, gifSearch, ttsAlign })));
  if (event.type !== "scene") throw new Error("missing scene");
  expect(ttsAlign).toHaveBeenCalledWith(lines.map(b => b.say), expect.objectContaining({ breathers: [1] }));
  expect(gifSearch).toHaveBeenCalledWith("trading seats", expect.any(AbortSignal));
  expect(provider.complete.mock.calls[0][0]).toContain("visual analogy");
  expect(event.scene.objects.some(o => o.type === "text")).toBe(false);
  const end = applyEventsAt(event.scene, event.timeline, event.timeline.totalSec);
  expect(end.objects.get("pair")?.slots?.map(s => s.value)).toEqual([1, 4]);
});

it.each(["failed", "stalled"])("skips a rejected scene after a %s repair without teaching or quizzing it", async kind => {
  const s = setup(2);
  const provider = { complete: vi.fn(async (prompt: string) => {
    if (prompt.startsWith("Fact-check")) return JSON.stringify([0, 1, 2, 3].map(beat =>
      ({ beat, verdict: prompt.includes("SceneAA") ? "unsupported" : "supported" })));
    if (prompt.startsWith("These narration beats")) {
      if (kind === "stalled") return new Promise<string>(() => {});
      throw new Error("offline");
    }
    if (prompt.startsWith("Write checkpoint")) return JSON.stringify([{ afterScene: 0, kind: "short",
      prompt: "What changes?", answer: "Size.", explanation: "The array grows.", source: "textbook" }]);
    return s.provider.complete(prompt);
  }) };
  const work = collect(streamVideo({ ...s.options, factCheck: true, provider }));
  await vi.runAllTimersAsync();
  const result = await work;
  expect(sceneEvents(result)).toMatchObject([
    { type: "error", scope: "scene", sceneId: "scene-1" }, { type: "scene", sceneId: "scene-2" },
  ]);
  const quiz = provider.complete.mock.calls.find(([p]) => p.startsWith("Write checkpoint"))![0];
  expect(quiz).not.toContain("SceneAA");
  expect(quiz).toContain("SceneAD");
  expect(result.find(e => e.type === "checkpoints")).toMatchObject({ items: [{ afterScene: 1 }] });
});
