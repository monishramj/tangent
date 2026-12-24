// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { videoJobs, type JobRequest } from "./jobs";
import { startSession } from "./session";
import type { PipelineEvent } from "./streamVideo";
import { fakeVideoStore, type SceneEvent } from "../storage/videos";
import { irCache, memoryJsonStore, sourceFor } from "../storage/store";
import { Blocked, CLOSING } from "../llm/steady";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), convertFileSrc: (p: string) => p }));
vi.mock("../media/giphy", async original => ({ ...await original<object>(), giphyKey: async () => null }));
beforeEach(() => {
  vi.mocked(invoke).mockReset().mockImplementation(async (cmd, args) =>
    cmd === "sidecar_call" && (args as { method: string }).method === "section_text" ? "The block rests. The shelf moves." : undefined);
});
afterEach(() => { vi.useRealTimers(); });

const ir = { outline_version: 2, sections: [{ id: "s1", title: "Blocks", level: 1, anchors: [], children: [], markdown: "The block rests. The shelf moves." },
  { id: "s2", title: "Shelves", level: 1, anchors: [], children: [], markdown: "The shelf moves." }] };
const ask = (sectionId = "s1", detail: JobRequest["detail"] = "standard"): JobRequest =>
  ({ title: sectionId, detail, parts: [{ pdfPath: "/b.pdf", sectionIds: [sectionId], name: "b.pdf", ir }] });
const scene = (n: number): SceneEvent => ({ type: "scene", sceneId: `scene-${n}`, scene: { scene: `scene-${n}`, objects: [], beats: [] } as never, timeline: { totalSec: 2 } as never, wavPath: `/tmp/tangent-${n}.wav`, generationMs: 1 });
type Options = Parameters<typeof startSession>[0];

/** Every session waits until the test hands it scenes, however late, like a slow computer would. */
function byHand() {
  const runs: { options: Options; finish: (n: number) => Promise<PipelineEvent>; fail: (n: number) => Promise<PipelineEvent>; checks: () => void; end: (e?: Error) => void }[] = [];
  const session = (options: Options) => {
    const queue: ({ value: PipelineEvent } | { error?: Error })[] = [];
    let wake = () => {};
    const push = (x: typeof queue[number]) => { queue.push(x); wake(); };
    for (const [, event] of options.resume!.finished) push({ value: event });
    const settle = async (event: PipelineEvent, n: number) => { const value = await options.onScene!(event, n - 1); push({ value }); return value; };
    runs.push({ options, finish: n => settle(scene(n), n), fail: n => settle({ type: "error", sceneId: `scene-${n}`, error: new Error("x"), scope: "scene" }, n),
      checks: () => push({ value: { type: "checkpoints", items: [] } }), end: error => push({ error }) });
    return {
      async next() {
        while (!queue.length) await new Promise<void>(resolve => { wake = resolve; });
        const x = queue.shift()!;
        if ("value" in x) return { done: false as const, value: x.value };
        if (x.error) throw x.error;
        return { done: true as const, value: undefined };
      },
      async return() { return { done: true as const, value: undefined }; },
    };
  };
  return { runs, session };
}
function setup(store = memoryJsonStore(), videoStore = fakeVideoStore()) {
  const { runs, session } = byHand();
  const jobs = videoJobs({ store, videoStore, session });
  const states = () => jobs.snapshot().map(j => `${j.title} ${j.held ? "held" : j.state}`);
  const run = async (n: number) => { await vi.waitFor(() => expect(runs).toHaveLength(n)); return runs[n - 1]; };
  return { store, videoStore, runs, jobs, states, run };
}
const settled = () => new Promise(resolve => setTimeout(resolve, 5));
const read = async (stream: AsyncIterable<PipelineEvent>, n: number) => {
  const out: string[] = [], it = stream[Symbol.asyncIterator]();
  while (out.length < n) { const { done, value } = await it.next(); if (done) { out.push("end"); break; } out.push("sceneId" in value ? value.sceneId : value.type); }
  await it.return?.();
  return out;
};

it("a player that leaves stops nothing, and a player that comes back sees everything so far", async () => {
  const { jobs, run, videoStore } = setup(), id = await jobs.start(ask());
  const one = await run(1);
  await one.finish(1);
  expect(await read(jobs.stream(id)!, 1)).toEqual(["scene-1"]); // it leaves here
  await one.finish(2);
  expect(one.options.signal!.aborted).toBe(false);
  expect(await read(jobs.stream(id)!, 2)).toEqual(["scene-1", "scene-2"]);
  const back = read(jobs.stream(id)!, 9);
  one.checks(); one.end();
  expect(await back).toEqual(["scene-1", "scene-2", "checkpoints", "end"]);
  expect(jobs.snapshot()).toEqual([]);
  expect(videoStore.bundles.get(id)).toMatchObject({ complete: true, checkpoints: [], scenes: [{ sceneId: "scene-1" }, { sceneId: "scene-2" }] });
});

it("asking for the same video twice, even at once, gives the same job; another level of detail is another video", async () => {
  const { jobs, states, run } = setup();
  const [a, b] = await Promise.all([jobs.start(ask()), jobs.start(ask())]);
  expect(a).toBe(b);
  await run(1);
  expect(await jobs.start(ask())).toBe(a);
  await jobs.start(ask("s1", "overview"));
  expect(states()).toEqual(["s1 making", "s1 waiting"]);
});

it("makes one video at a time, in order, and a waiting one can be removed", async () => {
  const { jobs, states, run, runs } = setup();
  await jobs.start(ask("s1")); const second = await jobs.start(ask("s2")); await jobs.start(ask("s2", "complete"));
  const one = await run(1);
  expect(states()).toEqual(["s1 making", "s2 waiting", "s2 waiting"]);
  await jobs.remove(second);
  await one.finish(1); one.end();
  await run(2);
  expect(runs[1].options.detail).toBe("complete");
  expect(states()).toEqual(["s2 making"]);
  expect(vi.mocked(invoke).mock.calls.filter(c => c[0] === "video_making").every(c => (c[1] as { on: boolean }).on)).toBe(true);
  await runs[1].finish(1); runs[1].end();
  await vi.waitFor(() => expect(vi.mocked(invoke)).toHaveBeenLastCalledWith("video_making", { on: false }));
});

it("results that arrive after a stop change nothing, on screen or on disk", async () => {
  const { jobs, run, videoStore, states } = setup(), id = await jobs.start(ask());
  const one = await run(1);
  await one.finish(1);
  jobs.stop(id);
  const before = JSON.stringify([jobs.snapshot(), [...videoStore.bundles]]);
  one.options.onProgress!({ step: "ready", scene: 1, scenesReady: 7, scenesTotal: 8, beats: [] });
  await expect(one.finish(2)).rejects.toThrow();
  await settled();
  expect(JSON.stringify([jobs.snapshot(), [...videoStore.bundles]])).toBe(before);
  expect(states()).toEqual(["s1 paused"]);
  jobs.resume(id);
  expect([...(await run(2)).options.resume!.finished.keys()]).toEqual([0]);
  expect(await read(jobs.stream(id)!, 1)).toEqual(["scene-1"]); // the same player goes on, nothing twice
});

it("scenes finished before an earlier one are kept, but never played or left behind early", async () => {
  const { jobs, run, videoStore } = setup(), id = await jobs.start(ask());
  const one = await run(1);
  await one.finish(1); await one.finish(3);
  expect(videoStore.bundles.get(id)).toMatchObject({ scenes: [{ sceneId: "scene-1" }], ahead: [{ sceneId: "scene-3" }] });
  await jobs.remove(id);
  expect(videoStore.bundles.get(id)!.scenes).toHaveLength(1);
  expect(videoStore.bundles.get(id)).not.toHaveProperty("ahead");
  const again = await jobs.start(ask());
  await (await run(2)).finish(2); // nothing playable yet
  await jobs.remove(again);
  expect(videoStore.bundles.has(again)).toBe(false);
});

it("one failed scene does not lose the rest, and Continue makes only that one", async () => {
  const { jobs, run, videoStore } = setup(), id = await jobs.start(ask());
  const one = await run(1);
  await one.finish(1); await one.fail(2); await one.finish(3); one.checks(); one.end();
  await vi.waitFor(() => expect(jobs.snapshot()[0]).toMatchObject({ state: "paused", reason: expect.stringMatching(/^1 scene couldn't be made/) }));
  expect(videoStore.bundles.get(id)!.scenes.map(s => s.sceneId)).toEqual(["scene-1", "scene-3"]);
  const old = jobs.stream(id);
  jobs.resume(id);
  expect(jobs.stream(id)).not.toBe(old);
  const two = await run(2);
  expect([...two.options.resume!.finished.keys()]).toEqual([0, 2]);
  expect(two.options.resume!.checkpoints).toEqual([]);
  await two.finish(2);
  expect(videoStore.bundles.get(id)!.scenes.map(s => s.sceneId)).toEqual(["scene-1", "scene-2", "scene-3"]);
  two.end();
  await vi.waitFor(() => expect(videoStore.bundles.get(id)!.complete).toBe(true));
});

it("a used-up limit pauses the video with the reason and holds the ones behind it until Continue", async () => {
  const { jobs, run, runs, states } = setup(), id = await jobs.start(ask("s1")); await jobs.start(ask("s2"));
  (await run(1)).end(new Blocked("You've used up your Claude Code limit."));
  await vi.waitFor(() => expect(states()).toEqual(["s1 paused", "s2 held"]));
  expect(jobs.snapshot()[0].reason).toBe("You've used up your Claude Code limit.");
  await settled();
  expect(runs).toHaveLength(1);
  jobs.resume(id);
  expect(states()).toEqual(["s1 making", "s2 waiting"]);
});

it("trouble with one video does not stop the next one", async () => {
  const { jobs, run, states } = setup(); await jobs.start(ask("s1")); await jobs.start(ask("s2"));
  (await run(1)).end(new Error("Invalid film script"));
  await run(2);
  expect(states()).toEqual(["s1 paused", "s2 making"]);
  expect(jobs.snapshot()[0].reason).toBe("Couldn't make this video. Continue to try again.");
});

it("after a crash everything is found again, paused, and nothing starts by itself", async () => {
  const first = setup(), id = await first.jobs.start(ask("s1")); await first.jobs.start(ask("s2"));
  const one = await first.run(1);
  one.options.onRun!({ plan: ["a", "b", "c"], scripts: [null] });
  one.options.onProgress!({ step: "script", scene: 0, scenesReady: 0, scenesTotal: 3, beats: [] });
  await one.finish(1); await settled();
  // The app is gone here; the next start has only the disk.
  const next = setup(first.store, first.videoStore);
  await Promise.all([next.jobs.load(), next.jobs.load()]); // StrictMode runs effects twice
  expect(next.states()).toEqual(["s1 paused", "s2 held"]);
  expect(next.jobs.snapshot()[0]).toMatchObject({ made: 1, total: 3 });
  expect(await read(next.jobs.stream(id)!, 1)).toEqual(["scene-1"]);
  await settled();
  expect(next.runs).toHaveLength(0);
  // Something new may be made without waking the old ones.
  await next.jobs.start(ask("s1", "overview"));
  const fresh = await next.run(1);
  await fresh.finish(1); fresh.end(); await settled();
  expect(next.states()).toEqual(["s1 paused", "s2 held"]);
  // Removing the one that offers Continue passes the offer on.
  await next.jobs.remove(id);
  expect(next.states()).toEqual(["s2 paused"]);
});

it("quitting is not a failure: the video is found where it was", async () => {
  const { jobs, run, store, states } = setup(); await jobs.start(ask());
  (await run(1)).end(new Error(CLOSING));
  await settled();
  expect(states()).toEqual(["s1 making"]);
  const next = setup(store);
  await next.jobs.load();
  expect(next.jobs.snapshot()[0]).toMatchObject({ state: "paused" });
  expect(next.jobs.snapshot()[0].reason).toBeUndefined();
});

it("saved work that cannot be read says so, and can start again", async () => {
  const first = setup(), id = await first.jobs.start(ask());
  (await first.run(1)).options.onRun!({ plan: ["a"], scripts: [null] }); await settled();
  await first.store.remove(`job-${id}`); // set aside as damaged
  const next = setup(first.store, first.videoStore);
  await next.jobs.load();
  expect(next.jobs.snapshot()[0]).toMatchObject({ state: "paused", lost: true, reason: expect.stringMatching(/can't be read/) });
  next.jobs.resume(id);
  expect(next.states()).toEqual(["s1 paused"]);
  await next.jobs.startAgain(id);
  expect((await next.run(1)).options.resume!.run).toBeUndefined();
  expect(next.states()).toEqual(["s1 making"]);
});

it("a damaged list of jobs opens empty and still works", async () => {
  const { jobs, states } = setup(memoryJsonStore({ jobs: { version: 1, jobs: "x" } }));
  await jobs.load();
  await jobs.start(ask());
  expect(states()).toEqual(["s1 making"]);
});

it("deleting the video while it is made leaves nothing behind", async () => {
  const { jobs, run, videoStore, store } = setup(), id = await jobs.start(ask());
  const one = await run(1), save = videoStore.save;
  let release = () => {};
  videoStore.save = async b => { await new Promise<void>(r => { release = r; }); return save(b); };
  const late = one.finish(1).catch(() => {}); // on its way to the disk right now
  await settled();
  const gone = jobs.discard(id).then(() => videoStore.remove(id));
  await settled(); release(); await gone; await late; await settled();
  expect(videoStore.bundles.size).toBe(0);
  expect(store.data.has(`job-${id}`)).toBe(false);
  expect(jobs.snapshot()).toEqual([]);
});

it("a source that left the library pauses its video with a reason, and the next one goes on", async () => {
  const { jobs, store, states, run } = setup();
  await jobs.start(ask("s1")); await run(1);
  const id = await jobs.start({ ...ask("s2"), parts: [{ ...ask("s2").parts[0], pdfPath: "/gone.pdf", name: "gone.pdf" }] });
  await irCache(store).remove(sourceFor("/gone.pdf").id);
  jobs.stop(jobs.snapshot()[0].id);
  await vi.waitFor(() => expect(jobs.snapshot().find(j => j.id === id)?.reason).toMatch(/“gone.pdf” isn't in your library/));
  expect(states()).toEqual(["s1 paused", "s2 paused"]);
});

it("a full disk is tried twice, then pauses with a plain reason", async () => {
  const { jobs, run, videoStore } = setup(); await jobs.start(ask());
  const save = vi.fn(async () => { throw new Error("No space left on device (os error 28)"); });
  videoStore.save = save;
  const one = await run(1);
  one.end(await one.finish(1).catch(e => e) as Error);
  await vi.waitFor(() => expect(jobs.snapshot()[0]).toMatchObject({ state: "paused", reason: expect.stringMatching(/disk may be full/) }));
  expect(save).toHaveBeenCalledTimes(2);
});

// The whole way through, with the real pipeline: only the AI, the narrator and the film checks are stand-ins.
const art = `<svg id="block" viewBox="0 0 120 120"><rect x="0" y="0" width="120" height="120" fill="#F5F5F4"/></svg>`;
const kind = (p: string) => p.startsWith("You write and storyboard") ? "script" : p.startsWith("You draw the pieces") ? "art" : p.startsWith("You animate") ? "motion" : "other";
it("after a crash behind scene 2, Continue pays for no script, drawing or scene a second time", async () => {
  const sceneOf = (p: string) => Number(/Write scene (\d)/.exec(p)?.[1] ?? 1);
  const says = (n: number) => [`The block ${["", "rests", "moves", "stops"][n]} here.`, "Then it glows."];
  const ai = (hangAt?: string) => {
    const calls: string[] = [];
    return { calls, complete: async (prompt: string) => {
      const k = kind(prompt), n = k === "script" ? sceneOf(prompt) : [1, 2, 3].find(i => prompt.includes(says(i)[0]) || prompt.includes(`see ${i}`)) ?? 0;
      const name = `${k} ${n}`;
      if (k !== "other") calls.push(name);
      if (name === hangAt) return new Promise<string>(() => {});
      if (k === "script") return JSON.stringify({ plan: ["one", "two", "three"], drawings: [{ id: "block", what: "a block", parts: [] }],
        beats: says(n).map(say => ({ say, treatment: "process", see: `see ${n}`, breath: 0.5, during_breath: "it rests" })) });
      return k === "art" ? art : k === "motion" ? `PLACE\npiece b block 800 600 1\nSTEPS\n1 "The block" show b\n1 end+0.1 light b` : "[]";
    } };
  };
  const ttsAlign = vi.fn(async (segments: string[], o?: { gapSec?: number[] }) => {
    let at = 0; const words: { word: string; start: number; end: number }[] = [], spans: { start: number; end: number }[] = [];
    segments.forEach((text, i) => { const start = at; for (const word of text.split(" ")) words.push({ word, start: at, end: ++at }); spans.push({ start, end: at }); at += o?.gapSec?.[i] ?? 0; });
    return { wavPath: "/tmp/a.wav", sec: at, words, segments: spans };
  });
  const session = (o: Options) => startSession({ ...o, ttsAlign, film: { inspect: async () => [], frames: async () => null } });
  const store = memoryJsonStore(), videoStore = fakeVideoStore();
  const before = ai("motion 3"), first = videoJobs({ store, videoStore, session, provider: before });
  const id = await first.start(ask());
  await vi.waitFor(() => expect(videoStore.bundles.get(id)?.scenes).toHaveLength(2));
  await vi.waitFor(() => expect(before.calls).toContain("motion 3"));
  await settled();
  // The app dies here, in the middle of scene 3.
  const after = ai(), next = videoJobs({ store, videoStore, session, provider: after });
  await next.load();
  expect(next.snapshot()[0]).toMatchObject({ state: "paused", made: 2, total: 3 });
  ttsAlign.mockClear();
  next.resume(id);
  await vi.waitFor(() => expect(videoStore.bundles.get(id)?.complete).toBe(true));
  expect(after.calls).toEqual(["motion 3"]);
  expect(ttsAlign).toHaveBeenCalledTimes(1);
  expect(videoStore.bundles.get(id)!.scenes.map(s => s.sceneId)).toEqual(["scene-1", "scene-2", "scene-3"]);
  expect([...store.data.keys()].filter(k => k.startsWith("job-"))).toEqual([]);
});
