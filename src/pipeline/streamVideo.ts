import { factCheckBeats } from "../gen/factCheck";
import { generateScript, type ScriptResult, type Beat, type DetailLevel } from "../gen/script";
import { generateGroupScene, recentFor } from "../gen/scene";
import { chunkBeats, type Figure, type ScenePlan } from "../gen/plan";
import { breathOf, cuesStillMatch, deliveryOf, filmTiming, finishFilm, generateCueSheet, generateFilmArt, generateFilmScript, type Drawing, type CueSheet } from "../gen/film";
import type { FilmTools } from "../film/inspect";
import type { FilmScene } from "../film/types";
import { checkSceneQuiz, END_QUIZ, generateCheckpoints, type Checkpoint, type Exercise } from "../gen/checkpoints";
import { resolveGifs, type GifSearch } from "../media/giphy";
import type { Delivery } from "./sidecarTts";
import { splitBeatAudio, type Segment } from "./splitAudio";
import { mathToSpeech } from "../speech/mathToSpeech";
import { compileOps } from "@motion/dsl/ops";
import { resolveAnchor, type Timeline, type Word } from "@motion/dsl/compile";
import { boxesFor } from "../follow/passages";
import { citedSources, oneSourceText, sceneSourceIds } from "../gen/sources";
import type { BeatBoxes, Passage } from "../follow/types";
import type { LLMProvider } from "../llm/provider";
import { FRACTION_ANCHOR, type Scene } from "@motion/dsl/schema";
import { devlog } from "../devlog";
import { knob } from "../devmode/knobs";
import { Blocked } from "../llm/steady";

const GROUP = "Generation";
const scenesAtOnce = knob("gen.concurrency", 3, { group: GROUP, label: "Scenes made at the same time", min: 1, max: 6 });
const scenesAhead = knob("gen.lookahead", 3, { group: GROUP, label: "Scenes made ahead of the one playing", min: 1, max: 10 });
const factChecking = knob("gen.factCheck", true, { group: GROUP, label: "Check facts against the source" });
const factSeconds = knob("gen.factSeconds", 20, { group: GROUP, label: "Longest wait for the fact check (s)", min: 2, max: 120 });
const speculativeFilm = knob("gen.speculativeFilm", true, { group: GROUP, label: "Start film narration and cues during fact checking" });
const deadlineReview = knob("gen.deadlineReview", true, { group: GROUP, label: "Fit visual checks and local repairs into playback deadlines" });
const reviewFrom = knob("gen.reviewFrom", 2, { group: GROUP, label: "First scene that gets a visual check", help: "1 checks every scene and makes the start slower; 99 never checks.", min: 1, max: 99 });

export type PipelineEvent =
  | { type: "scene"; sceneId: string; scene: Scene; timeline: Timeline; film?: FilmScene; wavPath: string; generationMs: number; factCheck?: "checked" | "unchecked"; passages?: BeatBoxes; passageIds?: string[][]; sourceIds?: string[] }
  /** scope "scene": this scene failed its retry too, so the player shows a skip card in its place. "script": part 2 of a templated script failed (nothing to skip over). */
  | { type: "error"; sceneId: string; error: Error; scope?: "scene" | "script" }
  | { type: "checkpoints"; items: Checkpoint[] };

/** Real generation progress for the loading UI: which step scene `scene` is on, and how many scenes are ready. */
/** "formulas" is set by the caller (App) while the section's formulas decode, before the pipeline starts. */
export type Progress = { step: "formulas" | "script" | "narration" | "animation" | "ready"; scene: number; scenesReady: number; scenesTotal: number; beats: string[]; formulas?: number };

export type SceneEvent = Extract<PipelineEvent, { type: "scene" }>;
/** Everything paid for so far that is not a finished scene. Saved as it grows; given back as `resume` to go on. */
export type FilmRun = { plan: string[]; scripts: ({ beats: Beat[]; drawings: Drawing[]; art?: string; title?: string; quiz?: unknown[] } | null)[] };
/** `finished` holds scenes by their place in the plan, from 0. */
export type Resume = { run?: FilmRun; finished: Map<number, SceneEvent>; checkpoints?: Checkpoint[] };

export type GenerationStatus = "writing script" | "generating narration" | "building scenes" | "done";

type Options = {
  onStatus?: (status: GenerationStatus) => void;
  sectionMarkdown: string;
  provider: LLMProvider;
  /**
   * Synthesize one scene WAV from its spoken beats (one segment each, separated by a short silence)
   * and return word times plus each segment's {start, end}, all on that WAV's clock.
   */
  ttsAlign: (segments: string[], options?: { signal?: AbortSignal; sceneId: string; gapSec?: number[] } & Delivery) => Promise<{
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
  /** Make chalk film scenes, checked with these tools. Absent = the older templated scenes. */
  film?: FilmTools;
  /** Films only: go on from here, asking again for nothing that is in it. */
  resume?: Resume;
  /** Films only: a script or a set of drawings arrived. */
  onRun?: (run: FilmRun) => void;
  /** A scene finished or was given up, in any order. It counts once this resolves; a failure ends the stream. */
  onScene?: (event: PipelineEvent, index: number) => Promise<PipelineEvent>;
};
type Group = { beats: Beat[]; plan: ScenePlan; drawings?: Drawing[]; art?: string; title?: string; quiz?: unknown[]; failed?: Error };
type Audio = Awaited<ReturnType<Options["ttsAlign"]>>;

/** Remember a job while it runs or once it worked; forget it when it fails, so a retry redoes only what broke. */
function keep<T>(make: () => Promise<T>): () => Promise<T> {
  let job: Promise<T> | undefined;
  return () => {
    job ??= make().catch(error => { job = undefined; throw error; });
    void job.catch(() => {});
    return job;
  };
}

/** Throws unless the audio, its word times and its segments are usable for these beats. */
function checkAudio(audio: Audio, spoken: string[]) {
  if (!audio.wavPath?.trim() || !Number.isFinite(audio.sec) || audio.sec <= 0 || !audio.words.length) throw new Error("Invalid alignment audio");
  let end = 0;
  for (const word of audio.words) {
    if (!word.word.trim() || !Number.isFinite(word.start) || !Number.isFinite(word.end)
      || word.start < end || word.end < word.start || word.end > audio.sec) throw new Error("Invalid alignment word timestamps");
    end = word.end;
  }
  if (audio.segments?.length !== spoken.length) throw new Error("Invalid alignment segments");
  end = 0;
  for (const seg of audio.segments) {
    if (!Number.isFinite(seg.start) || !Number.isFinite(seg.end) || seg.start < end || seg.end < seg.start || seg.end > audio.sec + 1e-6) throw new Error("Invalid alignment segments");
    end = seg.end;
  }
}
type Status = "idle" | "buffering" | "ready" | "done" | "aborted";

export function streamVideo({ sectionMarkdown, provider, ttsAlign, concurrency = scenesAtOnce(), lookahead = scenesAhead(), figures = [], passages = [], sources, exercises = [], detail = "standard", gifSearch = null, onProgress, signal, onStatus, clock = { now: () => Date.now() }, factCheck: factCheckWanted = false, film, resume, onRun, onScene }: Options) {
  const factCheck = factCheckWanted && factChecking();
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error("concurrency must be a positive integer");
  const controller = new AbortController();
  let state: Status = "idle";
  let stopped: Error | undefined;
  const abortError = () => stopped ?? new DOMException("Video generation aborted", "AbortError");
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
  /** Nothing can go on (no usage left, no disk, no voice): end every call and give the consumer the reason. */
  const stop = (reason: Error) => { if (!controller.signal.aborted) { stopped = reason; onAbort(); } };
  const noticing = <T,>(work: Promise<T>) => work.catch(e => { if (e instanceof Blocked) stop(e); throw e; });
  const checkAbort = () => { if (controller.signal.aborted) throw abortError(); };
  const providerWithSignal = (signal: AbortSignal): LLMProvider => ({
    complete(prompt, opts) {
      checkAbort();
      signal.throwIfAborted();
      const callSignal = opts?.signal ? AbortSignal.any([signal, opts.signal]) : signal;
      return Promise.race([noticing(provider.complete(prompt, { ...opts, signal: callSignal })), aborted]);
    },
  });
  const complete = providerWithSignal(controller.signal);
  const jobs = new Map<number, Promise<PipelineEvent>>();
  const ready = new Map<number, PipelineEvent>();
  let started = 0;
  let cursor = 0;
  let issued = 0;
  let active = 0;
  let groups: Group[] = [];
  let filmPlan: string[] = []; // one line per scene
  let planned = 0; // film scenes the plan promises, before their scripts exist
  let failedScenes = 0;
  const audioMs = new Map<number, number>();
  let openingReadyAt: number | undefined;
  const reviewBudget = (index: number) => {
    const now = clock.now();
    let needed = openingReadyAt ?? now;
    for (let previous = 0; previous < index; previous++) needed += audioMs.get(previous) ?? 0;
    return needed - now - 250;
  };
  let ready_ = 0, says: string[] = [];
  const progress = (step: Progress["step"], scene: number) => onProgress?.({ step, scene, scenesReady: ready_, scenesTotal: Math.max(groups.length, planned), beats: says });

  // A film's drawings take longer than the check, so even scene 1 can wait for it.
  const FACT_WAIT_MS = factSeconds() * 1000;
  async function checkScene(beats: Beat[], index: number) {
    const check = new AbortController();
    const abort = () => check.abort();
    let timer: ReturnType<typeof setTimeout> | undefined;
    controller.signal.addEventListener("abort", abort, { once: true });
    try {
      return await Promise.race([
        factCheckBeats({ beats, sources: passages.length ? passages : [{ id: "section", markdown: sectionMarkdown }], provider: providerWithSignal(check.signal) }).catch(() => null),
        new Promise<null>(resolve => { timer = setTimeout(() => { resolve(null); abort(); }, index === 0 && !film ? 8_000 : FACT_WAIT_MS); }),
        aborted,
      ]);
    } finally {
      clearTimeout(timer);
      controller.signal.removeEventListener("abort", abort);
    }
  }

  /** Where a scene's beats come from: page boxes, passage ids and sources, aligned with its beats. */
  const origins = (beats: Beat[]) => {
    const sourceIds = sceneSourceIds(beats, (sources ?? []).map(s => s.id));
    return { ...(passages.length ? { passages: beats.map(b => boxesFor(b.passages ?? [], passages)), passageIds: beats.map(b => b.passages ?? []) } : {}),
      ...(sourceIds ? { sourceIds } : {}) };
  };

  const finished = resume?.finished ?? new Map<number, SceneEvent>();
  const saveRun = () => { if (film && !controller.signal.aborted) onRun?.({ plan: filmPlan, scripts: groups.map(g => g.failed ? null : { beats: g.beats, drawings: g.drawings ?? [], ...(g.art ? { art: g.art } : {}), title: g.title, quiz: g.quiz }) }); };

  // Each film scene brings the questions planned with it; the set for the end comes last.
  const quizzes = new Map<number, Checkpoint[]>();
  const asking: Promise<void>[] = [];
  let newQuiz = false, wakeQuiz = () => {};
  /** Settles when the next scene's questions are ready, so they never wait for another scene. */
  const quizCame = () => new Promise<undefined>(resolve => { wakeQuiz = () => resolve(undefined); });
  for (const q of film ? resume?.checkpoints ?? [] : []) if (!q.id.startsWith(END_QUIZ)) quizzes.set(q.afterScene, [...(quizzes.get(q.afterScene) ?? []), q]);
  const sceneQuizzes = () => [...quizzes].sort(([a], [b]) => a - b).flatMap(([, items]) => items);
  /** Keep the planned questions that what is really said answers. Runs beside the drawing, so it delays nothing. */
  function checkQuiz(group: Group, index: number, beats: Beat[]) {
    if (!group.quiz?.length || quizzes.has(index)) return;
    const said = (all: Beat[]) => all.map(b => b.say).join(" "), ids = new Set(beats.flatMap(b => b.passages ?? []));
    const cited = passages.filter(p => ids.has(p.id)).map(p => p.markdown).join("\n\n");
    asking.push(checkSceneQuiz({ quiz: group.quiz, index, narration: said(beats), before: said(groups.slice(0, index).flatMap(g => g.beats)), source: cited || sectionMarkdown, provider: complete })
      .then(items => { quizzes.set(index, items); if (items.length) { newQuiz = true; wakeQuiz(); } if (group.quiz!.length > items.length) devlog(`quiz scene ${index + 1}: kept ${items.length} of ${group.quiz!.length}`); }, () => {}));
  }

  async function buildFilm(tools: FilmTools, group: Group, index: number): Promise<PipelineEvent> {
    const sceneId = `scene-${index + 1}`, start = clock.now();
    if (group.failed) {
      failedScenes++;
      return { type: "error", sceneId, error: group.failed, scope: "scene" };
    }
    // Drawings depend only on the storyboard, so they run beside the fact check and the voice.
    const art = keep(async () => {
      if (group.art !== undefined) return group.art;
      const drawn = await generateFilmArt({ drawings: group.drawings ?? [], beats: group.beats, provider: complete });
      group.art = drawn;
      saveRun();
      return drawn;
    });
    void art();
    progress("narration", index);
    onStatus?.("generating narration");
    let error = new Error("Scene generation failed");
    try {
      const checking = factCheck ? checkScene(group.beats, index) : undefined;
      const original = group.beats;
      const initialSpoken = original.map(beat => mathToSpeech(beat.say));
      const makeVoice = (beats: Beat[], spoken: string[]) => keep(async () => {
        const audio = await Promise.race([noticing(ttsAlign(spoken, { sceneId, signal: controller.signal, gapSec: beats.map(breathOf), ...deliveryOf(beats, spoken) })), aborted]);
        checkAudio(audio, spoken);
        return audio;
      });
      const makeCues = async (beats: Beat[], spoken: string[], storyboard: boolean): Promise<CueSheet> => {
        const drawings = group.drawings;
        const pieces = storyboard && drawings?.length && drawings.every(drawing => drawing.layout)
          ? { drawings } : { art: await art() };
        return generateCueSheet({ ...pieces, beats, spoken, provider: complete });
      };
      const speculative = !!checking && speculativeFilm();
      const initialVoice = makeVoice(original, initialSpoken);
      const initialCues = keep(() => makeCues(original, initialSpoken, true));
      if (speculative) {
        void initialVoice();
        void initialCues();
      }
      const verdict = await checking;
      checkAbort();
      if (verdict?.log.length) devlog(`fact-check scene ${index + 1}: ${verdict.log.join("; ")}`);
      const beats = verdict?.beats ?? original;
      checkQuiz(group, index, beats);
      const spoken = beats.map(beat => mathToSpeech(beat.say));
      const narrationChanged = spoken.length !== initialSpoken.length || spoken.some((say, i) => say !== initialSpoken[i]);
      const pictureChanged = beats.length !== original.length || beats.some((beat, i) => beat.visualIntent !== original[i].visualIntent);
      const voice = narrationChanged ? makeVoice(beats, spoken) : initialVoice;
      let cues = keep(async () => {
        if (speculative && !pictureChanged) {
          const candidate = await initialCues();
          if (cuesStillMatch(candidate, initialSpoken, spoken)) return candidate;
        }
        return makeCues(beats, spoken, !pictureChanged);
      });
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const [audio, sheet, drawn] = await Promise.all([voice().then(a => { progress("animation", index); onStatus?.("building scenes"); return a; }), cues(), art()]);
          checkAbort();
          const clips = splitBeatAudio(spoken, audio);
          const timing = filmTiming(spoken, clips, audio.segments);
          audioMs.set(index, clips.reduce((total, clip) => total + clip.duration * 1000, 0));
          // Scene 1 plays as soon as its geometry is clean; later scenes have the time for a look at real frames.
          const finished = await finishFilm({ cues: sheet, art: drawn, beats, drawings: group.drawings, timing, tools, provider: complete, review: index + 1 >= reviewFrom(), ...(deadlineReview() ? { reviewBudgetMs: () => reviewBudget(index), localEdits: true, opening: index === 0 } : {}), source: sectionMarkdown });
          checkAbort();
          const scene: Scene = { scene: sceneId, objects: [], beats: spoken.map(say => ({ say, actions: [] })) };
          group.beats = beats;
          if (narrationChanged || pictureChanged) saveRun(); // later scripts and questions follow what is really said
          ready_++; progress("ready", index);
          if (index === 0) {
            openingReadyAt = clock.now();
            devlog(`generation: first-scene-ready +${openingReadyAt - started}ms`);
          }
          return { type: "scene", sceneId, scene, timeline: compileOps(scene, clips, 0), film: group.title ? { ...finished, title: group.title } : finished, wavPath: audio.wavPath, generationMs: clock.now() - start,
            ...(factCheck ? { factCheck: verdict?.checked ? "checked" as const : "unchecked" as const } : {}), ...origins(beats) };
        } catch (cause) {
          checkAbort();
          error = cause instanceof Error ? cause : new Error(String(cause));
          if (/^Cue sheet/.test(error.message)) cues = keep(() => makeCues(beats, spoken, false));
        }
      }
    } catch (cause) {
      checkAbort();
      error = cause instanceof Error ? cause : new Error(String(cause));
    }
    failedScenes++;
    group.art = undefined; // the drawings may be the reason, so another go gets new ones
    saveRun();
    devlog(`generation: ${sceneId} skipped after retry (${failedScenes} this session): ${error.message}`);
    return { type: "error", sceneId, error, scope: "scene" };
  }

  async function build(group: Group, index: number): Promise<PipelineEvent> {
    if (film) return buildFilm(film, group, index);
    const { beats: initial, plan } = group;
    let beats = initial;
    // Bound the whole check (including repairs), rather than adding a fresh wait after TTS.
    let verdict = factCheck ? checkScene(beats, index) : undefined;
    void verdict?.catch(() => {});
    let checkStatus: "checked" | "unchecked" | undefined;
    async function applyCheck() {
      if (!verdict) return false;
      const r = await verdict;
      verdict = undefined;
      checkStatus = r?.checked ? "checked" : "unchecked";
      if (r) {
        beats = r.beats;
        if (r.log.length) devlog(`fact-check scene ${index + 1}: ${r.log.join("; ")}`);
      } else devlog(`fact-check scene ${index + 1}: unchecked (timed out or failed; numeric gate only)`);
      return r?.sayChanged ?? false;
    }
    const sceneId = `scene-${index + 1}`;
    const start = clock.now();
    let error = new Error("Scene generation failed");
    let audio: Awaited<ReturnType<Options["ttsAlign"]>> | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        checkAbort();
        onStatus?.("generating narration");
        progress("narration", index);
        if (index > 0) await applyCheck();
        let spoken = beats.map(beat => mathToSpeech(beat.say));
        // One wav per scene, one segment per beat: the sidecar puts a pause after each beat and reports
        // where each beat starts, so clips are cut on real boundaries.
        // Audio survives a failed scene attempt; only the DSL is retried.
        audio ??= await Promise.race([ttsAlign(spoken, { sceneId, signal: controller.signal }), aborted]);
        if (await applyCheck()) {
          spoken = beats.map(beat => mathToSpeech(beat.say));
          // Scene 1 overlaps checking and narration for TTFF; a rewrite needs matching audio.
          audio = undefined;
          audio = await Promise.race([ttsAlign(spoken, { sceneId, signal: controller.signal }), aborted]);
        }
        checkAbort();
        try { checkAudio(audio, spoken); } catch (e) { audio = undefined; throw e; }
        const clips = splitBeatAudio(spoken, audio);
        onStatus?.("building scenes");
        progress("animation", index);
        const sourceIdsKnown = new Set((sources ?? []).map(s => s.id));
        const perBeatSource = sourceIdsKnown.size > 1 ? beats.map(b => oneSourceText(b, passages, sourceIdsKnown)) : undefined;
        const result = await generateGroupScene({ beats, plan, figures, provider: complete, sceneNo: index + 1, recent: recentFor(groups.slice(0, index).map(g => g.plan)), source: perBeatSource ? undefined : sectionMarkdown, perBeatSource });
        checkAbort();
        const scene = result.scene;
        if (!scene) throw new Error(`Invalid scene DSL: ${result.errors[result.errors.length - 1]?.[0]?.message ?? "unknown"}`);
        await Promise.race([resolveGifs(scene, gifSearch, controller.signal), aborted]);
        checkAbort();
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
        ready_++; progress("ready", index);
        if (index === 0) devlog(`generation: first-scene-ready +${clock.now() - started}ms`);
        // Origins are aligned with scene.beats (like `spoken`); absent when the IR has no passages.
        return { type: "scene", sceneId, scene, timeline, wavPath: audio.wavPath, generationMs: clock.now() - start,
          ...(checkStatus ? { factCheck: checkStatus } : {}), ...origins(beats) };
      } catch (cause) {
        checkAbort();
        error = cause instanceof Error ? cause : new Error(String(cause));
      }
    }
    failedScenes++;
    devlog(`generation: ${sceneId} skipped after retry (${failedScenes} this session): ${error.message}`);
    return { type: "error", sceneId, error, scope: "scene" };
  }

  const sceneReadyAt = new Map<number, number>();

  function fill() {
    // Window = the scene being awaited plus `lookahead` after it; a paused consumer bounds all prefetch.
    while (!controller.signal.aborted && active < concurrency && issued < groups.length
      && issued <= cursor + lookahead) {
      const index = issued++;
      active++;
      const done = finished.get(index);
      if (done && film) checkQuiz(groups[index], index, groups[index].beats);
      const job = (done ? Promise.resolve(done) : build(groups[index], index).then(event => onScene ? onScene(event, index) : event)).then(event => {
        ready.set(index, event);
        if (film && event.type === "scene") sceneReadyAt.set(index, clock.now() - started);
        return event;
      }).catch(error => { stop(error); throw error; }).finally(() => { active--; fill(); });
      jobs.set(index, job);
      void job.catch(() => {});
    }
  }

  async function* run(): AsyncGenerator<PipelineEvent, void, unknown> {
    try {
      checkAbort();
      started = clock.now();
      ready_ = finished.size;
      if (finished.size) openingReadyAt = started;
      for (const [index, event] of finished) audioMs.set(index, event.timeline.totalSec * 1000);
      onStatus?.("writing script");
      progress("script", 0);
      devlog("generation: script-part-1-start +0ms");
      const valid = (script: ScriptResult) => {
        if (!script.beats || script.violations.length) throw new Error("Invalid script: " + script.violations.slice(0, 5).map(v => `beat ${v.beat} ${v.rule}: ${v.message}`).join(" | "));
        return script.beats;
      };
      const shared = { sectionMarkdown, provider: complete, detail, passages, sources };
      const filmGroup = (script: NonNullable<FilmRun["scripts"][number]>): Group => ({ beats: script.beats, drawings: script.drawings, art: script.art, title: script.title, quiz: script.quiz,
        plan: { start: says.length, count: script.beats.length, concept: script.beats[0].visualIntent, visualPlan: script.beats.map(b => b.visualIntent).join(" Then: ") } });
      const twice = async <T,>(make: () => Promise<T>): Promise<T> => {
        try { return await make(); } catch { checkAbort(); return make(); }
      };
      // For templated scenes: the outline of what part 2 must cover.
      let outline = "";
      const saved = resume?.run?.scripts ?? [];
      if (film) {
        if (resume?.run && saved[0]) {
          filmPlan = resume.run.plan;
          groups = [filmGroup(saved[0])];
        } else {
          const opening = await generateFilmScript(shared);
          filmPlan = opening.plan;
          groups = [filmGroup(opening)];
          saveRun();
        }
        planned = filmPlan.length;
      } else {
        const opening = await generateScript({ ...shared, part: "opening" });
        const beats = valid(opening);
        outline = opening.outline!;
        groups = chunkBeats(beats).map(plan => ({ plan, beats: beats.slice(plan.start, plan.start + plan.count) }));
      }
      const beats = groups.flatMap(g => g.beats);
      says = beats.map(b => b.say);
      devlog(`generation: script-part-1-ready +${clock.now() - started}ms`);
      fill();
      let scriptDone = false;
      let continuationError: PipelineEvent | undefined;
      let grew = () => {}; // wakes the consumer when another scene's script arrives
      // Part 2 overlaps scene 1, including TTS; it can never reject an already playing scene.
      const continuation = (async () => {
        devlog(`generation: script-part-2-start +${clock.now() - started}ms`);
        if (film) {
          // One scene's script at a time, each continuing the last. A scene whose script fails twice is skipped in its place.
          for (let i = 1; i < filmPlan.length; i++) {
            const have = saved[i];
            let next: Group;
            try {
              next = filmGroup(have ?? await twice(() => generateFilmScript({ ...shared, part: { index: i, plan: filmPlan, previous: groups.flatMap(g => g.beats) } })));
            } catch (error) {
              checkAbort();
              next = { beats: [], plan: { start: says.length, count: 0, concept: "", visualPlan: "" }, failed: error instanceof Error ? error : new Error(String(error)) };
            }
            groups.push(next);
            says = [...says, ...next.beats.map(b => b.say)];
            if (!have) saveRun();
            fill();
            grew();
          }
        } else {
          const rest = valid(await twice(() => generateScript({ ...shared, part: { previous: beats, outline } })));
          const offset = beats.length;
          says = [...says, ...rest.map(b => b.say)];
          groups.push(...chunkBeats(rest).map(plan => ({ plan: { ...plan, start: plan.start + offset }, beats: rest.slice(plan.start, plan.start + plan.count) })));
        }
        devlog(`generation: script-part-2-ready +${clock.now() - started}ms`);
        fill();
      })().catch(cause => {
        continuationError = { type: "error", sceneId: `scene-${groups.length + 1}`, error: cause instanceof Error ? cause : new Error(String(cause)), scope: "script" };
        devlog(`generation: script-part-2-failed +${clock.now() - started}ms`);
      }).finally(() => { scriptDone = true; });
      // Wait for the full scene list for checkpoints, without delaying any playable scene.
      const saidBefore = film ? resume?.checkpoints?.filter(q => q.id.startsWith(END_QUIZ)) : resume?.checkpoints;
      let checkpoints: Checkpoint[] | null = saidBefore?.length || (saidBefore && !film) ? saidBefore : null, sent = false;
      // With fact checking enabled, wait for repairs/cuts so checks use the narration that actually shipped.
      let releaseChecks = () => {};
      const narrationReady = factCheck || film ? new Promise<void>(resolve => { releaseChecks = resolve; }) : Promise.resolve();
      const knownSources = new Set((sources ?? []).map(s => s.id));
      const pending = checkpoints ? Promise.resolve() : continuation.then(() => narrationReady).then(() => Promise.all(asking)).then(() => generateCheckpoints({
        ...(film ? { asked: sceneQuizzes().map(q => q.prompt) } : {}), sectionMarkdown, exercises, figures,
        scenes: groups.map(g => g.beats.map(b => b.say).join(" ")),
        passages: passages.filter(p => groups.some(g => g.beats.some(b => b.passages?.includes(p.id)))),
        sceneSources: knownSources.size > 1 ? groups.map(g => {
          const ids = g.beats.map(b => citedSources(b, knownSources));
          return ids.length && ids.every(x => x.length === 1 && x[0] === ids[0][0]) ? [ids[0][0]] : [];
        }) : undefined,
        provider: complete }))
        .then(items => { checkpoints = items; }, () => { checkpoints = []; });
      let neededAt: number | undefined;
      while (cursor < groups.length || !scriptDone) {
        while (newQuiz) { newQuiz = false; yield { type: "checkpoints", items: sceneQuizzes() }; }
        if (cursor === groups.length) {
          await Promise.race([continuation, new Promise<void>(resolve => { grew = resolve; }), quizCame(), aborted]);
          checkAbort();
          if (cursor === groups.length || newQuiz) continue;
        }
        const event = await Promise.race([jobs.get(cursor)!, quizCame(), aborted]);
        checkAbort();
        if (!event) continue;
        if (film && event.type === "scene") {
          const readyAt = sceneReadyAt.get(cursor) ?? clock.now() - started;
          neededAt ??= readyAt;
          devlog(`generation: ${event.sceneId} ready +${readyAt}ms, needed +${Math.round(neededAt)}ms (continuous playback)`);
          neededAt = Math.max(neededAt, readyAt) + event.timeline.totalSec * 1000;
        }
        sceneReadyAt.delete(cursor);
        ready.delete(cursor);
        jobs.delete(cursor++);
        fill();
        yield event;
        if (!film && checkpoints && !sent) { sent = true; yield { type: "checkpoints", items: checkpoints }; }
      }
      releaseChecks();
      if (continuationError) yield continuationError;
      // The last scene's questions do not wait for the end set to be written.
      if (film) { await Promise.race([Promise.all(asking), aborted]); checkAbort(); if (newQuiz) { newQuiz = false; yield { type: "checkpoints", items: sceneQuizzes() }; } }
      if (!sent) { await Promise.race([Promise.all([pending, ...asking]), aborted]); yield { type: "checkpoints", items: [...sceneQuizzes(), ...(checkpoints ?? [])] }; }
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
