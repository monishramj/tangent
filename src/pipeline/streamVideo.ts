import { factCheckBeats } from "../gen/factCheck";
import { generateScript, targetBeats, type ScriptResult, type Beat, type DetailLevel } from "../gen/script";
import { generateGroupScene, recentFor } from "../gen/scene";
import { chunkBeats, groupLesson, type Figure, type ScenePlan } from "../gen/plan";
import { generateCheckpoints, type Checkpoint, type Exercise } from "../gen/checkpoints";
import { resolveGifs, type GifSearch } from "../media/giphy";
import { splitBeatAudio, type Segment } from "./splitAudio";
import { mathToSpeech } from "../speech/mathToSpeech";
import { endBoard } from "@motion/stage/board";
import { compileOps } from "@motion/dsl/ops";
import { resolveAnchor, type Timeline, type Word } from "@motion/dsl/compile";
import { boxesFor } from "../follow/passages";
import { citedSources, oneSourceText, sceneSourceIds } from "../gen/sources";
import type { BeatBoxes, Passage } from "../follow/types";
import type { LLMProvider } from "../llm/provider";
import { FRACTION_ANCHOR, type Scene } from "@motion/dsl/schema";
import { devlog } from "../devlog";

export type PipelineEvent =
  | { type: "scene"; sceneId: string; scene: Scene; timeline: Timeline; wavPath: string; generationMs: number; factCheck?: "checked" | "unchecked"; passages?: BeatBoxes; passageIds?: string[][]; sourceIds?: string[] }
  /** scope "scene": this scene failed its retry too, so the player shows a skip card in its place. "script": part 2 of the script failed (nothing to skip over). */
  | { type: "error"; sceneId: string; error: Error; scope?: "scene" | "script" }
  | { type: "checkpoints"; items: Checkpoint[] };

/** Real generation progress for the loading UI: which step scene `scene` is on, and how many scenes are ready. */
/** "formulas" is set by the caller (App) while the section's formulas decode, before the pipeline starts. */
export type Progress = { step: "formulas" | "script" | "narration" | "animation" | "ready"; scene: number; scenesReady: number; scenesTotal: number; beats: string[]; formulas?: number };

export type GenerationStatus = "writing script" | "generating narration" | "building scenes" | "done";

type Options = {
  onStatus?: (status: GenerationStatus) => void;
  sectionMarkdown: string;
  provider: LLMProvider;
  /**
   * Synthesize one scene WAV from its spoken beats (one segment each, separated by a short silence)
   * and return word times plus each segment's {start, end}, all on that WAV's clock.
   */
  ttsAlign: (segments: string[], options?: { signal?: AbortSignal; sceneId: string; breathers?: number[] }) => Promise<{
    wavPath: string; sec: number; words: Word[]; segments: Segment[];
  }>;
  concurrency?: number;
  /** Scenes allowed to be in flight or ready beyond the one being played. */
  lookahead?: number;
  figures?: Figure[];
  /** Source blocks with page boxes (textbook follow-along); beats name them and scenes carry their boxes. */
  passages?: Passage[];
  /** Source blocks; passage ids are `sourceId/passageId` only with multiple sources. */
  sources?: { id: string; markdown: string }[];
  exercises?: Exercise[];
  /** How much of the section the script covers (see DetailLevel). */
  detail?: DetailLevel;
  gifSearch?: GifSearch | null;
  onProgress?: (p: Progress) => void;
  signal?: AbortSignal;
  clock?: { now(): number };
  /** Fact-check each scene against its source. Production sessions enable this; direct callers opt in. */
  factCheck?: boolean;
};
type Status = "idle" | "buffering" | "ready" | "done" | "aborted";

/** Short sources stay intact. On long chapters, keep the source for each writing
 * request near 12 beats and split at passage boundaries. Multi-source synthesis
 * needs the whole selection to merge shared topics. */
export function writingWindows(sectionMarkdown: string, passages: Passage[], detail: DetailLevel, multi: boolean) {
  const total = targetBeats(sectionMarkdown, detail);
  const whole = [{ sectionMarkdown, passages }];
  if (multi || total <= 18) return whole;
  const blocks = passages.length ? passages : sectionMarkdown.split(/\n\s*\n/).map(markdown => ({ markdown, id: "", boxes: [] }));
  if (blocks.length < 2) return whole;
  const sizes = blocks.map(b => b.markdown.trim().split(/\s+/).length);
  const target = sizes.reduce((a, b) => a + b, 0) / Math.ceil(total / 12);
  const parts: Passage[][] = [];
  let n = 0;
  for (const [i, block] of blocks.entries()) {
    if (!i || n >= target || (n >= target * .65 && n + sizes[i] > target * 1.2)) {
      parts.push([]);
      n = 0;
    }
    parts[parts.length - 1].push(block);
    n += sizes[i];
  }
  if (parts.length > 1 && n < target * .4) parts[parts.length - 2].push(...parts.pop()!);
  if (parts.length === 1) return whole;
  return parts.map(p => ({ sectionMarkdown: p.map(b => b.markdown).join("\n\n"), passages: passages.length ? p : [] }));
}

export function streamVideo({ sectionMarkdown, provider, ttsAlign, concurrency = 3, lookahead = 3, figures = [], passages = [], sources, exercises = [], detail = "standard", gifSearch = null, onProgress, signal, onStatus, clock = { now: () => Date.now() }, factCheck = false }: Options) {
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error("concurrency must be a positive integer");
  if (!Number.isInteger(lookahead) || lookahead < 0) throw new Error("lookahead must be a non-negative integer");
  const controller = new AbortController();
  let state: Status = "idle";
  const abortError = () => new DOMException("Video generation aborted", "AbortError");
  let rejectAbort!: (reason: Error) => void;
  const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
  void aborted.catch(() => {});
  controller.signal.addEventListener("abort", () => rejectAbort(abortError()), { once: true });
  const onAbort = () => {
    state = "aborted";
    controller.abort();
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  if (signal?.aborted) onAbort();
  const checkAbort = () => { if (controller.signal.aborted) throw abortError(); };
  const providerWithSignal = (signal: AbortSignal): LLMProvider => ({
    complete(prompt, opts) {
      checkAbort();
      signal.throwIfAborted();
      return Promise.race([provider.complete(prompt, { ...opts, signal }), aborted]);
    },
  });
  const complete = providerWithSignal(controller.signal);
  const jobs = new Map<number, Promise<PipelineEvent>>();
  const ready = new Map<number, PipelineEvent>();
  let started = 0;
  let cursor = 0;
  let issued = 0;
  let active = 0;
  let groups: { beats: Beat[]; plan: ScenePlan }[] = [];
  let failedScenes = 0;
  let ready_ = 0, says: string[] = [];
  let estimate = 0;
  const progress = (step: Progress["step"], scene: number) => onProgress?.({ step, scene, scenesReady: ready_, scenesTotal: Math.max(estimate, groups.length), beats: says });

  // The sidecar is serial. Checks finish out of order, so give the next
  // available slot to the earliest playable scene with speech waiting.
  let speaking = false;
  const speechQueue: { index: number; start: () => void }[] = [];

  const FACT_WAIT_MS = 20_000;
  async function checkScene(beats: Beat[], index: number) {
    const check = new AbortController();
    const abort = () => check.abort();
    controller.signal.addEventListener("abort", abort, { once: true });
    // Bound each request by the same deadline. Racing the entire check against
    // null could reinstate rejected claims if the repair was the step that hung.
    const deadline = new Promise<never>((_, reject) => check.signal.addEventListener("abort",
      () => reject(new Error("Fact check deadline reached")), { once: true }));
    const timer = setTimeout(abort, index === 0 ? 8_000 : FACT_WAIT_MS);
    const verifier = providerWithSignal(check.signal);
    try {
      return await Promise.race([
        factCheckBeats({
          beats, sources: passages.length ? passages : [{ id: "section", markdown: sectionMarkdown }],
          provider: { complete: (p, opts) => Promise.race([verifier.complete(p, opts), deadline]) },
        }),
        aborted,
      ]);
    } finally {
      clearTimeout(timer);
      controller.signal.removeEventListener("abort", abort);
    }
  }

  async function build({ beats: initial, plan }: { beats: Beat[]; plan: ScenePlan }, index: number, previous?: Promise<PipelineEvent>): Promise<PipelineEvent> {
    let beats = initial;
    // Bound the whole check (including repairs), rather than adding a fresh wait after TTS.
    let verdict = factCheck ? checkScene(beats, index) : undefined;
    void verdict?.catch(() => {});
    let checkStatus: "checked" | "unchecked" | undefined;
    async function applyCheck() {
      if (!verdict) return false;
      const r = await verdict;
      verdict = undefined;
      checkStatus = r.checked ? "checked" : "unchecked";
      beats = r.beats;
      if (r.log.length) devlog(`fact-check scene ${index + 1}: ${r.log.join("; ")}`);
      return r.sayChanged;
    }
    const sceneId = `scene-${index + 1}`;
    const start = clock.now();
    let error = new Error("Scene generation failed");
    let audio: Awaited<ReturnType<Options["ttsAlign"]>> | undefined;
    async function narrate(spoken: string[]) {
      if (speaking) await new Promise<void>(start => {
        speechQueue.push({ index, start });
        speechQueue.sort((a, b) => a.index - b.index);
      });
      speaking = true;
      try {
        checkAbort();
        const breathers = beats.flatMap((b, i) => b.visual?.template === "gif" ? [i] : []);
        const voice = ttsAlign(spoken, { sceneId, signal: controller.signal, ...(breathers.length ? { breathers } : {}) });
        return await Promise.race([voice, aborted]);
      } finally {
        const next = speechQueue.shift();
        speaking = !!next;
        next?.start();
      }
    }
    async function design() {
      const continues = beats[0]?.visual?.keep || beats[0]?.visual?.template === "gif" || /^continue:/i.test(beats[0]?.visualIntent);
      // Only dependent drawings need the prior result. Independent ones build
      // out of order, and the speech worker never waits for the previous drawing.
      const last = continues ? await previous : undefined;
      checkAbort();
      const board = last?.type === "scene" ? endBoard(last.scene, last.timeline) : [];
      const sourceIdsKnown = new Set((sources ?? []).map(s => s.id));
      const perBeatSource = sourceIdsKnown.size > 1 ? beats.map(b => oneSourceText(b, passages, sourceIdsKnown)) : undefined;
      const result = await generateGroupScene({ beats, plan, initial: board, figures, provider: complete, sceneNo: index + 1,
        before: groups[index - 1]?.beats.slice(-1)[0]?.say, gifs: !!gifSearch,
        recent: recentFor(groups.slice(Math.max(0, index - 8), index).map(g => g.plan)), source: perBeatSource ? undefined : sectionMarkdown, perBeatSource });
      if (result.scene) await resolveGifs(result.scene, gifSearch, controller.signal);
      return result;
    }
    let visuals: ReturnType<typeof design> | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        checkAbort();
        onStatus?.("generating narration");
        progress("narration", index);
        if (index > 0) await applyCheck();
        if (!beats.length) break;
        let spoken = beats.map(beat => mathToSpeech(beat.say));
        // Start audio immediately. A fact-check can repair the words, so the
        // drawing consumes the checked script and only changed audio is redone.
        const voice = audio ? Promise.resolve(audio) : narrate(spoken);
        void voice.catch(() => {});
        const changed = await applyCheck();
        if (!beats.length) break;
        if (changed) spoken = beats.map(beat => mathToSpeech(beat.say));
        visuals ??= design();
        void visuals.catch(() => {});
        // Queue the correction while the obsolete take is still in flight.
        audio = await (changed ? narrate(spoken) : voice);
        checkAbort();
        if (!audio.wavPath?.trim() || !Number.isFinite(audio.sec) || audio.sec <= 0 || !audio.words.length)
          { audio = undefined; throw new Error("Invalid alignment audio"); }
        // The sidecar rounds timestamps to milliseconds but returns the exact
        // sample duration. Allow that rounded endpoint on the last word/segment.
        const endLimit = Math.max(audio.sec, Math.round(audio.sec * 1000) / 1000);
        let end = 0;
        for (const word of audio.words) {
          if (!word.word.trim() || !Number.isFinite(word.start) || !Number.isFinite(word.end)
            || word.start < end || word.start > audio.sec || word.end < word.start || word.end > endLimit)
            { audio = undefined; throw new Error("Invalid alignment word timestamps"); }
          end = word.end;
        }
        if (audio.segments?.length !== spoken.length) { audio = undefined; throw new Error("Invalid alignment segments"); }
        end = 0;
        for (const seg of audio.segments) {
          if (!Number.isFinite(seg.start) || !Number.isFinite(seg.end) || seg.start < end || seg.start > audio.sec || seg.end < seg.start || seg.end > endLimit)
            { audio = undefined; throw new Error("Invalid alignment segments"); }
          end = seg.end;
        }
        let clips;
        try { clips = splitBeatAudio(spoken, audio); }
        catch (e) { audio = undefined; throw e; }
        const lastClip = clips[clips.length - 1];
        const lastWord = lastClip.words[lastClip.words.length - 1];
        lastWord.end = Math.min(lastWord.end, lastClip.duration);
        onStatus?.("building scenes");
        progress("animation", index);
        const result = await visuals.catch(cause => { visuals = undefined; throw cause; });
        checkAbort();
        const scene = result.scene;
        if (!scene) {
          // The designer already had its repair. Repeating the same two prompts
          // would double the token ceiling for a deterministic validation error.
          error = new Error(`Invalid scene DSL: ${result.errors.slice(-1)[0]?.[0]?.message ?? "unknown"}`);
          break;
        }
        scene.scene = sceneId;
        scene.beats.forEach((beat, i) => {
          if (!("say" in beat)) return;
          beat.say = spoken[i];
          beat.actions = beat.actions.map(action => FRACTION_ANCHOR.test(action.at) ? action : ({ ...action, at: mathToSpeech(action.at) }));
        });
        // Anchors the TTS spoke differently (e.g. "LEGv 8" vs "LEGv eight"): snap to a token that was spoken, else the word at the same relative position.
        scene.beats.forEach((beat, i) => {
          if (!("say" in beat)) return;
          const words = clips[i]?.words ?? [];
          beat.actions = beat.actions.map(action => {
            if (resolveAnchor(words, action.at) >= 0 || !words.length) return action;
            const token = action.at.split(/\s+/).find(t => resolveAnchor(words, t) >= 0);
            if (token) return { ...action, at: token };
            const idx = Math.min(words.length - 1, Math.floor(Math.max(0, beat.say.toLowerCase().indexOf(action.at.toLowerCase())) / beat.say.length * words.length));
            return { ...action, at: words[idx].word };
          });
        });
        // pause 0: beats are contiguous slices of the single wav (each clip already ends with its pause).
        const timeline = compileOps(scene, clips, 0);
        groups[index].beats = beats;
        if (beats !== initial) says = groups.flatMap(g => g.beats.map(b => b.say));
        ready_++; progress("ready", index);
        if (index === 0) devlog(`generation: first-scene-ready +${clock.now() - started}ms`);
        const sourceIds = sceneSourceIds(beats, (sources ?? []).map(s => s.id));
        return { type: "scene", sceneId, scene, timeline, wavPath: audio.wavPath, generationMs: clock.now() - start,
          ...(checkStatus ? { factCheck: checkStatus } : {}),
          // Aligned with scene.beats (like `spoken`); absent when the IR has no passages.
          ...(passages.length ? { passages: beats.map(b => boxesFor(b.passages ?? [], passages)), passageIds: beats.map(b => b.passages ?? []) } : {}),
          ...(sourceIds ? { sourceIds } : {}) };
      } catch (cause) {
        checkAbort();
        error = cause instanceof Error ? cause : new Error(String(cause));
      }
    }
    if (!beats.length) error = new Error("No verified explanation remained after checking this section.");
    groups[index].beats = [];
    says = groups.flatMap(g => g.beats.map(b => b.say));
    failedScenes++;
    devlog(`generation: ${sceneId} skipped${beats.length ? " after retry" : " after verification"} (${failedScenes} this session): ${error.message}`);
    return { type: "error", sceneId, error, scope: "scene" };
  }

  // Retain one predecessor even when already yielded before the next script part arrives.
  let lastIssued: Promise<PipelineEvent> | undefined;
  function fill() {
    // Window = the scene being awaited plus `lookahead` after it; a paused consumer bounds all prefetch.
    while (!controller.signal.aborted && active < concurrency && issued < groups.length
      && issued <= cursor + lookahead) {
      const index = issued++;
      active++;
      const job = build(groups[index], index, lastIssued).then(event => {
        ready.set(index, event);
        return event;
      }).finally(() => { active--; fill(); });
      lastIssued = job;
      jobs.set(index, job);
      void job.catch(() => {});
    }
  }

  async function* run(): AsyncGenerator<PipelineEvent, void, unknown> {
    try {
      checkAbort();
      onStatus?.("writing script");
      progress("script", 0);
      started = clock.now();
      devlog("generation: script-part-1-start +0ms");
      const valid = (script: ScriptResult) => {
        if (!script.beats || script.violations.length) throw new Error("Invalid script: " + script.violations.slice(0, 5).map(v => `beat ${v.beat} ${v.rule}: ${v.message}`).join(" | "));
        return script.beats;
      };
      const windows = writingWindows(sectionMarkdown, passages, detail, (sources?.length ?? 0) > 1);
      if (windows.length > 1) estimate = Math.ceil(targetBeats(sectionMarkdown, detail) / 4);
      const write = (i: number, part: "opening" | { previous: Beat[]; outline: string }) => generateScript({
        ...windows[i], provider: complete, detail, sources, gifs: !!gifSearch, part,
        window: windows.length > 1 ? { index: i, total: windows.length } : undefined,
      });
      const opening = await write(0, "opening");
      const beats = valid(opening);
      devlog(`generation: script-part-1-ready +${clock.now() - started}ms`);
      says = beats.map(b => b.say);
      groups = chunkBeats(beats).map(plan => ({ plan, beats: beats.slice(plan.start, plan.start + plan.count) }));
      fill();
      let scriptDone = false;
      let continuationError: PipelineEvent | undefined;
      // Wake the ordered consumer as each portion arrives, even if the next
      // request has not resolved. A paused consumer also bounds writing ahead.
      let notify = () => {}, advance = () => {};
      const continuation = (async () => {
        devlog(`generation: script-part-2-start +${clock.now() - started}ms`);
        let previous = beats;
        for (let i = 0; i < windows.length; i++) {
          while (i && groups.length - cursor > lookahead + 1) {
            await Promise.race([new Promise<void>(resolve => { advance = resolve; }), aborted]);
          }
          checkAbort();
          let script: ScriptResult | undefined;
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              script = await write(i, { previous, outline: i ? "Continue through the new source passages in order." : opening.outline! });
              break;
            } catch (error) {
              checkAbort();
              if (attempt === 1) throw error;
            }
          }
          const rest = valid(script!);
          const offset = says.length;
          says = [...says, ...rest.map(b => b.say)];
          groups.push(...groupLesson(rest).map(plan => ({ plan: { ...plan, start: plan.start + offset }, beats: rest.slice(plan.start, plan.start + plan.count) })));
          // Keep the original question and the latest drawing and lines within a fixed budget.
          const recent = [...previous, ...rest];
          const drawing = [...recent].reverse().find(b => !b.visual?.keep && b.visual?.template !== "gif");
          const context = new Set([beats[0], drawing, ...recent.slice(-6)]);
          previous = recent.filter(b => context.has(b));
          fill();
          notify();
        }
        devlog(`generation: script-part-2-ready +${clock.now() - started}ms`);
      })().catch(cause => {
        continuationError = { type: "error", sceneId: `scene-${groups.length + 1}`, error: cause instanceof Error ? cause : new Error(String(cause)), scope: "script" };
        devlog(`generation: script-part-2-failed +${clock.now() - started}ms`);
      }).finally(() => { scriptDone = true; estimate = 0; notify(); });
      // Wait for the full scene list for checkpoints, without delaying any playable scene.
      let checkpoints: Checkpoint[] | null = null, sent = false;
      // With fact checking enabled, wait for repairs/cuts so checks use the narration that actually shipped.
      let releaseChecks = () => {};
      const narrationReady = factCheck ? new Promise<void>(resolve => { releaseChecks = resolve; }) : Promise.resolve();
      const knownSources = new Set((sources ?? []).map(s => s.id));
      const pending = continuation.then(() => narrationReady).then(async () => {
        const spoken = groups.flatMap((g, index) => g.beats.length ? [{ ...g, index }] : []);
        if (!spoken.length) return [];
        const cited = new Set(spoken.flatMap(g => g.beats.flatMap(b => b.passages ?? [])));
        const items = await generateCheckpoints({ sectionMarkdown, exercises, figures,
          scenes: spoken.map(g => g.beats.map(b => b.say).join(" ")),
          passages: passages.filter(p => cited.has(p.id)),
          sceneSources: knownSources.size > 1 ? spoken.map(g => {
            const ids = g.beats.map(b => citedSources(b, knownSources));
            return ids.length && ids.every(x => x.length === 1 && x[0] === ids[0][0]) ? [ids[0][0]] : [];
          }) : undefined,
          provider: complete });
        return items.map(item => ({ ...item, afterScene: spoken[item.afterScene].index }));
      })
        .then(items => { checkpoints = items; }, () => { checkpoints = []; });
      while (cursor < groups.length || !scriptDone) {
        if (cursor === groups.length) {
          await Promise.race([new Promise<void>(resolve => { notify = resolve; }), aborted]);
          checkAbort();
          if (cursor === groups.length) continue;
        }
        const event = await Promise.race([jobs.get(cursor)!, aborted]);
        checkAbort();
        ready.delete(cursor);
        jobs.delete(cursor++);
        advance();
        fill();
        yield event;
        if (checkpoints && !sent) { sent = true; yield { type: "checkpoints", items: checkpoints }; }
      }
      releaseChecks();
      if (continuationError) yield continuationError;
      if (!sent) { await Promise.race([pending, aborted]); yield { type: "checkpoints", items: checkpoints ?? [] }; }
    } finally {
      if (state !== "aborted") { state = "done"; onStatus?.("done"); }
      controller.abort();
      signal?.removeEventListener("abort", onAbort);
      ready.clear();
      jobs.clear();
    }
  }
  const generator = run();
  return {
    next() {
      if (state === "idle") state = "buffering";
      return generator.next();
    },
    return() {
      if (state !== "aborted") state = "done";
      controller.abort();
      signal?.removeEventListener("abort", onAbort);
      return generator.return();
    },
    [Symbol.asyncIterator]() { return this; },
    /** Scenes that failed their retry this session (each becomes a skip card). */
    failedScenes() { return failedScenes; },
    bufferedAhead() { return ready.size; },
    status(): Status {
      return state === "buffering" && ready.has(cursor) ? "ready" : state;
    },
  };
}
