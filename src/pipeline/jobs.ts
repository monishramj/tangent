// Videos being made. They belong to the app, not to a screen: screens read `snapshot` and `stream`, and
// leaving one stops nothing. One video is made at a time, the others wait in order. Everything paid for is
// on disk as soon as it exists (finished scenes in the video, scripts and drawings in `job-<id>`), so after
// a stop, a crash or a restart a video goes on from its first missing scene.
import { invoke } from "@tauri-apps/api/core";
import { sectionsExercises, sectionsFigures, sectionsPassages, sectionsText, type IR } from "../home/api";
import { inTurn, irCache, newId, sourceFor, tauriJsonStore, type JsonStore } from "../storage/store";
import { sceneEvent, storedScene, tauriVideoStore, type StoredScene, type VideoBundle, type VideoStore } from "../storage/videos";
import { withFormulas } from "../library";
import { stripWatermarks } from "../gen/sanitize";
import { tagPassages } from "../gen/sources";
import type { DetailLevel } from "../gen/script";
import { giphyKey, giphySearch } from "../media/giphy";
import { Blocked, CLOSING } from "../llm/steady";
import type { LLMProvider } from "../llm/provider";
import { plainError } from "../plainError";
import { devlog } from "../devlog";
import { startSession } from "./session";
import type { FilmRun, PipelineEvent, Progress } from "./streamVideo";

export type JobPart = { pdfPath: string; sectionIds: string[]; name: string };
export type JobRequest = { title: string; detail: DetailLevel; parts: (JobPart & { ir: IR })[] };
export type Job = {
  /** Also the id of the video being made. */
  id: string; title: string; detail: DetailLevel; parts: JobPart[]; createdAt: number;
  /** A waiting job that is `held` starts only after the user continues a paused one. */
  state: "making" | "waiting" | "paused"; held?: boolean;
  /** Why it paused, in plain words. None after a stop or a restart. */
  reason?: string;
  /** Its saved work cannot be read: it can only start again or go. */
  lost?: boolean;
  /** A script was saved, so there is something to go on from. */
  begun?: boolean;
  made: number; total: number; progress?: Progress;
};
/** Something is wrong with this video only; the next one can be made. The message is for the user. */
class Unmakeable extends Error {}
type Session = Pick<ReturnType<typeof startSession>, "next" | "return">;
type SavedJobs = { version: 1; jobs: Omit<Job, "made" | "total" | "progress">[] };
type SavedRun = { version: 1; run: FilmRun };

const LIST = "jobs", runDoc = (id: string) => `job-${id}`;
const sameVideo = (r: { detail: DetailLevel; parts: JobPart[] }) => JSON.stringify([r.detail, r.parts.map(p => [p.pdfPath, p.sectionIds])]);
const sceneNo = (sceneId: string) => Number(sceneId.replace("scene-", "")) - 1;

/** What the finished video says it was made from. */
export function sourceOf({ title, parts: [first, ...rest] }: Pick<Job, "title" | "parts">): VideoBundle["source"] {
  const at = (p: JobPart) => ({ id: sourceFor(p.pdfPath).id, pdfPath: p.pdfPath, sectionId: p.sectionIds.join("+") });
  return { ...(rest.length ? { id: sourceFor(first.pdfPath).id } : {}), pdfPath: first.pdfPath, sectionId: first.sectionIds.join("+"), sectionTitle: title,
    ...(rest.length ? { also: rest.map(p => ({ ...at(p), sectionTitle: p.name })) } : {}) };
}

/** Every event of one video so far. Any number of players read it, each from the start; it ends when the making does. */
function eventLog() {
  const events: PipelineEvent[] = [];
  let ended = false, wake: (() => void)[] = [];
  const wakeAll = () => { const all = wake; wake = []; all.forEach(f => f()); };
  return {
    events,
    push(event: PipelineEvent) { events.push(event); wakeAll(); },
    end() { ended = true; wakeAll(); },
    stream: { [Symbol.asyncIterator]() {
      let at = 0, left = false;
      return {
        async next(): Promise<IteratorResult<PipelineEvent>> {
          while (!left && at >= events.length && !ended) await new Promise<void>(resolve => wake.push(resolve));
          return !left && at < events.length ? { done: false, value: events[at++] } : { done: true, value: undefined };
        },
        async return(): Promise<IteratorResult<PipelineEvent>> { left = true; wakeAll(); return { done: true, value: undefined }; },
      };
    } } satisfies AsyncIterable<PipelineEvent>,
  };
}

/** The scenes of a video in progress, and which of them can be played: everything before the first one still missing. */
function sceneShelf(saved: VideoBundle | null) {
  const made = new Map<number, StoredScene>([...(saved?.scenes ?? []), ...(saved?.ahead ?? [])].map(s => [sceneNo(s.sceneId), s]));
  // A gap between saved scenes is one that could not be made. It stays passed over until it is, so the video never shrinks.
  const last = Math.max(-1, ...(saved?.scenes ?? []).map(s => sceneNo(s.sceneId)));
  const failed = new Set(Array.from({ length: last + 1 }, (_, i) => i).filter(i => !made.has(i)));
  return { made, failed, split() {
    let upto = 0;
    while (made.has(upto) || failed.has(upto)) upto++;
    const all = [...made].sort(([a], [b]) => a - b), pick = (playable: boolean) => all.filter(([i]) => i < upto === playable).map(([, s]) => s);
    return { scenes: pick(true), ahead: pick(false) };
  } };
}

export type VideoJobs = ReturnType<typeof videoJobs>;
export function videoJobs({ store = tauriJsonStore, videoStore = tauriVideoStore, provider, session = startSession }: {
  store?: JsonStore; videoStore?: VideoStore; provider?: LLMProvider; session?: (options: Parameters<typeof startSession>[0]) => Session;
} = {}) {
  let jobs: Job[] = [];
  let loading: Promise<void> | undefined;
  let current: { id: string; controller: AbortController; ended: Promise<void> } | undefined;
  const logs = new Map<string, ReturnType<typeof eventLog>>();
  const listeners = new Set<() => void>();
  const find = (id: string) => jobs.find(j => j.id === id);
  const show = (next: Job[]) => { jobs = next; listeners.forEach(f => f()); };
  const set = (id: string, change: Partial<Job>) => show(jobs.map(j => j.id === id ? { ...j, ...change } : j));
  const persist = () => store.write(LIST, { version: 1, jobs: jobs.map(({ made: _made, total: _total, progress: _progress, ...job }) => job) } satisfies SavedJobs)
    .catch(e => devlog(`jobs: list not saved: ${String(e)}`));
  const logOf = (id: string) => { let log = logs.get(id); if (!log) logs.set(id, log = eventLog()); return log; };
  /** The first held job shows Continue; the ones behind it follow. */
  const offer = () => { const first = jobs.find(j => j.held); if (first) set(first.id, { state: "paused", held: undefined }); };
  const add = ({ title, detail, parts }: Pick<Job, "title" | "detail" | "parts">) => {
    const id = newId("v");
    show([...jobs, { id, title, detail, parts, createdAt: Date.now(), state: "waiting", made: 0, total: 0 }]);
    void persist(); pump();
    return id;
  };
  /** Tells the rest of the app: files being read wait meanwhile, and the narrator leaves memory after the last video. */
  const working = (on: boolean) => { void inTurn(listeners, "working", () => invoke("video_making", { on })).catch(() => {}); };

  const load = () => loading ??= (async () => {
    const saved = await store.read<SavedJobs>(LIST);
    const list = saved?.version === 1 && Array.isArray(saved.jobs) ? saved.jobs.filter(j => j?.id && j.parts?.length) : [];
    const found: Job[] = [];
    let offered = false;
    for (const job of list) {
      const bundle = await videoStore.load(job.id).catch(() => null);
      if (bundle?.complete) { void store.remove(runDoc(job.id)).catch(() => {}); continue; } // closed between the last save and the list
      const run = job.begun ? await store.read<SavedRun>(runDoc(job.id)).catch(() => null) : null;
      const lost = job.begun && (run?.version !== 1 || !Array.isArray(run.run?.scripts));
      if (job.state === "making" && !lost) offered = true;
      const { scenes, ahead } = sceneShelf(bundle).split();
      const log = logOf(job.id);
      let at = 0;
      for (const scene of scenes) {
        for (; at < sceneNo(scene.sceneId); at++) log.push({ type: "error", sceneId: `scene-${at + 1}`, error: new Error("not made"), scope: "scene" });
        log.push(sceneEvent(scene)); at++;
      }
      found.push({ ...job, made: scenes.length + ahead.length, total: run?.run?.plan?.length ?? 0,
        ...(job.state === "waiting" ? { held: true } : { state: "paused" as const, held: undefined }),
        ...(lost ? { state: "paused" as const, held: undefined, lost, reason: "The saved work for this video can't be read. Start again or remove it." } : {}) });
    }
    show([...found, ...jobs]);
    // Using AI again after a restart is the user's choice.
    if (!offered) offer();
  })().catch(e => { loading = undefined; throw e; });

  async function prepare(job: Job, signal: AbortSignal) {
    const several = job.parts.length > 1, parts = [];
    for (const { pdfPath, sectionIds, name } of job.parts) {
      const id = sourceFor(pdfPath).id, cached = await irCache(store).get(id);
      signal.throwIfAborted();
      if (!cached) throw new Unmakeable(`“${name}” isn't in your library, or hasn't been read yet. Add it again, then continue.`);
      const ir = await withFormulas(pdfPath, cached, sectionIds, store,
        n => { if (n && !signal.aborted) set(job.id, { progress: { step: "formulas", formulas: n, scene: 0, scenesReady: job.made, scenesTotal: job.total, beats: [] } }); }, signal);
      parts.push({ id, sectionIds, markdown: stripWatermarks(await sectionsText(ir, sectionIds, signal)), passages: sectionsPassages(ir, sectionIds),
        figures: sectionsFigures(ir, sectionIds), exercises: sectionsExercises(ir, sectionIds) });
      signal.throwIfAborted();
    }
    const markdown = parts.map(p => p.markdown).filter(Boolean).join("\n\n");
    if (!markdown.trim()) throw new Unmakeable(`${several ? "These sections have" : "This section has"} no text to make a video from.`);
    const key = await giphyKey().catch(() => null);
    return { irSection: { markdown, passages: tagPassages(parts), figures: parts.flatMap(p => p.figures), exercises: parts.flatMap(p => p.exercises) },
      sources: parts.map(p => ({ id: p.id, markdown: p.markdown })), gifSearch: key ? giphySearch(key) : null };
  }

  /** Make what is missing of one video. Returns when it ended; nothing is written or shown after `signal` aborts. */
  async function make(job: Job, signal: AbortSignal) {
    const saved = await videoStore.load(job.id).catch(() => null);
    const run = job.begun ? (await store.read<SavedRun>(runDoc(job.id)))?.run : undefined;
    signal.throwIfAborted();
    const shelf = sceneShelf(saved), finished = new Map([...shelf.made].map(([i, s]) => [i, sceneEvent(s)]));
    let checkpoints = saved?.checkpoints;
    const log = logOf(job.id), known = new Set(log.events.flatMap(e => "sceneId" in e ? [e.sceneId] : []));
    /** One save at a time, each with everything there is by then. Tried twice; without a disk there is no point in going on. */
    const save = (complete = false) => inTurn(shelf, "save", async () => {
      signal.throwIfAborted();
      const { scenes, ahead } = shelf.split();
      const bundle: VideoBundle = { id: job.id, title: job.title, detail: job.detail, createdAt: job.createdAt, complete, source: sourceOf(job), scenes,
        ...(ahead.length ? { ahead } : {}), ...(checkpoints ? { checkpoints } : {}) };
      const stored = await videoStore.save(bundle).catch(() => { signal.throwIfAborted(); return videoStore.save(bundle); }).catch(e => {
        signal.throwIfAborted();
        devlog(`video save failed ${String(e)}`);
        throw new Blocked("Couldn't save this video. Your disk may be full. Free some space, then continue.");
      });
      for (const s of [...stored.scenes, ...(stored.ahead ?? [])]) shelf.made.set(sceneNo(s.sceneId), s); // now with lasting paths
    });

    const stream = session({ ...await prepare(job, signal), provider, signal, detail: job.detail,
      resume: { run, finished, checkpoints },
      onStatus: s => devlog(`status ${s}`),
      onProgress: progress => { if (!signal.aborted) set(job.id, { progress, made: progress.scenesReady, total: progress.scenesTotal || job.total }); },
      onRun: run => {
        void store.write(runDoc(job.id), { version: 1, run } satisfies SavedRun).then(() => {
          if (find(job.id)?.begun) return;
          set(job.id, { begun: true }); return persist();
        }).catch(e => devlog(`job ${job.id}: script not saved: ${String(e)}`));
      },
      onScene: async (event, index) => {
        if (event.type !== "scene") { shelf.failed.add(index); return event; }
        shelf.made.set(index, storedScene(event)); shelf.failed.delete(index);
        await save();
        return { ...event, wavPath: shelf.made.get(index)!.audioFile };
      } });
    const stopped = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
    stopped.catch(() => {});
    try {
      for (;;) {
        const { done, value: event } = await Promise.race([stream.next(), stopped]);
        if (done) break;
        if (event.type === "checkpoints") { checkpoints = event.items; await save(); }
        signal.throwIfAborted();
        if (!("sceneId" in event) || !known.has(event.sceneId)) log.push(event);
      }
      const missing = shelf.failed.size;
      if (missing) signal.throwIfAborted(); else await save(true); // once this is saved the video is done, whatever was pressed
      log.end();
      if (missing) { set(job.id, { state: "paused", progress: undefined, reason: shelf.made.size ? `${missing} ${missing === 1 ? "scene" : "scenes"} couldn't be made. Continue to try again.` : "None of its scenes could be made. Continue to try again." }); return; }
      forget(job.id);
      await store.remove(runDoc(job.id)).catch(() => {});
    } finally {
      void stream.return().catch(() => {});
      await inTurn(shelf, "save", async () => {}); // a save under way ends before anyone touches this video again
    }
  }
  const forget = (id: string) => { show(jobs.filter(j => j.id !== id)); logs.get(id)?.end(); logs.delete(id); void persist(); };

  function pump() {
    if (current) return;
    const job = jobs.find(j => j.state === "waiting" && !j.held);
    working(!!job);
    if (!job) return;
    const controller = new AbortController(), { signal } = controller;
    set(job.id, { state: "making", reason: undefined, progress: undefined });
    const ended = Promise.resolve().then(() => make(job, signal)).catch(e => {
      // Stopped or removed: whoever did it has said so already. Closing: it is found paused at the next start.
      if (signal.aborted || (e instanceof Blocked && e.closing) || String(e).includes(CLOSING)) return;
      devlog(`job ${job.id} paused: ${String(e)}`);
      set(job.id, { state: "paused", progress: undefined, reason: e instanceof Blocked || e instanceof Unmakeable ? e.message : `Couldn't make this video. ${plainError(e, "Continue to try again.")}` });
      if (e instanceof Blocked) show(jobs.map(j => j.state === "waiting" ? { ...j, held: true } : j)); // the next video would meet the same trouble
    }).then(async () => { await persist(); if (current?.controller === controller) current = undefined; pump(); });
    current = { id: job.id, controller, ended };
    void persist();
  }
  /** Let go of a job that may be running, and wait until it has let go of the disk. */
  async function release(id: string) {
    const running = current?.id === id ? current : undefined;
    running?.controller.abort(new DOMException("Stopped", "AbortError"));
    return running?.ended;
  }
  /** Take a job off the list, wherever it was. */
  async function drop(id: string) {
    await load();
    const job = find(id);
    if (!job) return;
    const ended = release(id);
    forget(id);
    if (job.state === "paused") offer(); // someone else must be able to wake those that wait behind it
    await ended;
    await store.remove(runDoc(id)).catch(() => {});
  }

  /** Continue a paused job, and let those waiting behind it follow. */
  function resume(id: string) {
    const job = find(id);
    if (!job || job.lost || job.state === "making") return;
    // A scene that was passed over may appear after all, so players start again from the first one.
    if (logs.get(id)?.events.some(e => e.type === "error")) { logs.get(id)!.end(); logs.delete(id); }
    show(jobs.map(j => j.id === id ? { ...j, state: "waiting", held: undefined, reason: undefined } : j.held ? { ...j, held: undefined } : j));
    void persist(); pump();
  }

  return {
    snapshot: () => jobs,
    subscribe: (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; },
    /** Find the videos an earlier run of the app left unfinished. Nothing starts by itself. */
    load,
    /** The events of a job, for a player. Another object once the job is made again from its first scene. */
    stream: (id: string): AsyncIterable<PipelineEvent> | undefined => find(id) && logOf(id).stream,
    /** Make a video, or go on with the same one if it is already here. Returns its id. */
    async start({ title, detail, parts }: JobRequest) {
      await load();
      for (const { pdfPath, ir } of parts) { const { id } = sourceFor(pdfPath); if (!await irCache(store).get(id)) await irCache(store).set(id, ir); }
      const same = jobs.find(j => sameVideo(j) === sameVideo({ detail, parts }));
      if (!same) return add({ title, detail, parts: parts.map(({ pdfPath, sectionIds, name }) => ({ pdfPath, sectionIds, name })) });
      if (same.state === "paused" || same.held) resume(same.id);
      return same.id;
    },
    /** Pause the one being made. What it has stays, and the next one starts. */
    stop(id: string) {
      if (find(id)?.state !== "making") return;
      set(id, { state: "paused", reason: undefined, progress: undefined });
      void persist(); void release(id);
    },
    resume,
    /** Take it off the list. The scenes that play from the start stay as a shorter video. */
    async remove(id: string) {
      await drop(id);
      const saved = await videoStore.load(id).catch(() => null);
      if (!saved) return;
      const { ahead: _, ...video } = saved;
      if (video.scenes.length) await videoStore.save(video); else await videoStore.remove(id);
    },
    /** Take it off the list; the caller deletes the video. */
    discard: drop,
    /** Throw away what cannot be used any more and make the same video from the beginning. Returns the new id. */
    async startAgain(id: string) {
      const job = find(id);
      if (!job) return;
      await drop(id);
      await videoStore.remove(id);
      return add(job);
    },
  };
}
