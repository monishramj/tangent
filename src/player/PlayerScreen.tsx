import { readWatchProgress, saveWatchProgress, WATCHED_FRACTION } from "../storage/watchProgress";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import useKeybinds from "@/hooks/useKeybinds";
import { syncMenu } from "@/menu";
import Icon, { type IconName } from "@/components/Icon";
import Stage from "@/Stage";
import FilmStage from "@/film/FilmStage";
import { useVideoQuality, type VideoQuality, type VideoQualityStatus } from "@/film/videoQuality";
import type { FilmScene } from "@/film/types";
import { devOn, subscribeKnobs } from "@/devmode/knobs";
import { offerScene } from "@/devmode/scene";
import type { VideoStore } from "@/storage/videos";
import type { VisibleFilmItem } from "@motion/film";
import type { LLMProvider } from "@/llm/provider";
import { selectedProvider } from "@/llm/registry";
import type { PipelineEvent, Progress } from "@/pipeline/streamVideo";
import type { Checkpoint } from "@/gen/checkpoints";
import { tauriJsonStore, threads as threadStore, newId, type JsonStore, type Thread } from "@/storage/store";
import type { Annotation } from "@motion/annotations";
import { applyEventsAt } from "@motion/stage/scene";
import { describeScene, visibleObjects } from "@motion/stage/describe";
import { ask, buildTutorContext, resumeTime } from "@/tutor/tutor";
import { currentPassageIds } from "@/tutor/glue";
import type { Passage } from "@/follow/types";
import { narrationLines, nowSayingAt, transcriptUntil } from "@/tutor/narration";
import { plainError } from "@/plainError";
import { devlog } from "@/devlog";
import { SceneQueue } from "@motion/player/queue";
import { bufferClock, retireAudio, unlockAudioOnGesture } from "@motion/player/bufferClock";
import SidePanel, { type Tab } from "./SidePanel";
import ChalkPlaceholder from "@/components/ChalkPlaceholder";
import Loading, { useGenerationPercent } from "./Loading";
import { askReport } from "@/report";
import Textbook from "./Textbook";
import TextSource from "./TextSource";
import SourceFollow, { type FollowSource } from "./SourceFollow";
import { isPhotoSource } from "@/gen/transcribe";
import type { TextbookSource } from "@/follow/types";
import { isOfficeSource } from "@/storage/library";
import { captionSize, dropGlassIfSlow, useStepPreference } from "@/displayPreferences";
import Captions, { captionCues, captionLayout } from "./Captions";
import Sections, { sceneTitle, useScenePictures } from "./Sections";
import type { EndedPlayback, EndNavigation, VideoPart } from "./endedPlayback";
import Checks, { type CheckStatus } from "./Checks";
import CheckpointCard, { results, type CheckpointResult } from "./CheckpointCard";
import Quiz from "./Quiz";
import EndScreen from "./EndScreen";
import Confetti from "./Confetti";
import PlayerSettings, { SPEEDS } from "./PlayerSettings";
import { WindowButtons } from "@/components/TitleBar";
import { CourseDrawing, courseDrawing } from "@/home/drawings";
import { colorStyle } from "@/storage/courseColors";
import PlayerTour from "@/tour/PlayerTour";
import { did, getTour, setTour } from "@/tour/state";
import SkipCard, { isSkip, skipScene } from "./skipCard";
import "./seek.css";

type StreamedScene = Extract<PipelineEvent, { type: "scene" }>;
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const iconBtn = "relative grid size-10 @max-[380px]:size-7 shrink-0 place-items-center rounded-full text-fg/80 transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-40 disabled:hover:bg-transparent aria-pressed:text-fg aria-expanded:bg-surface-2";
// Absolute filesystem paths (sidecar WAVs, saved bundles) go through the asset protocol; URLs pass through.
const audioSrc = (p: string) => p.startsWith("/") && "__TAURI_INTERNALS__" in window ? convertFileSrc(p) : p;
const CC_KEY = "tangent.cc";
// The Home "Make video" click (same document) is the gesture that lets the shared AudioContext run later.
if (typeof window !== "undefined" && typeof AudioContext !== "undefined") unlockAudioOnGesture();
const readCc = () => { try { return localStorage.getItem(CC_KEY) !== "off"; } catch { return true; } };
const SPEED_KEY = "tangent.speed";
const readSpeed = () => { try { const v = Number(localStorage.getItem(SPEED_KEY)); return SPEEDS.includes(v) ? v : 1; } catch { return 1; } };
const statusOf = (r?: CheckpointResult): CheckStatus => !r ? "upcoming" : r.skipped ? "skipped" : r.correct ? "right" : "wrong";
export const IDLE_MS = 2500; // playing + no pointer/key activity this long → the chrome fades out
const THUMB_W = 480;
const DRAG_REST_MS = 120;
/** Scenes kept drawn behind the one on screen. Bigger pictures take too much memory for that. */
const KEPT: Partial<Record<VideoQuality, number>> = { Auto: 2, "720p": 2, "1080p": 1 };

export type PlayerProps = {
  stream: AsyncIterable<PipelineEvent>;
  title: string;
  course?: { name: string; emoji?: string; color?: string };
  videoId?: string; // threads + checkpoint results persist under this id
  passages?: Passage[];
  section?: string; // source markdown for the tutor
  provider?: LLMProvider;
  store?: JsonStore;
  videoStore?: VideoStore; // developer mode saves an edited scene here
  progress?: Progress;
  /** Its making waits or is paused: said where the video would otherwise be loading. */
  hold?: { text: string; action?: { label: string; run: () => void } };
  onBack?: () => void;
  autoPlay?: boolean;
  trackWatch?: boolean;
  /** Seconds to open at, instead of where it was left. */
  startAt?: number;
  getEndNavigation?: () => EndNavigation;
  textbook?: TextbookSource;
  /** More than one source: the textbook panel follows the beat's source. */
  followSources?: FollowSource[];
  sourceLoading?: boolean;
};

export default function PlayerScreen({ stream, title, course, videoId, section = "", passages = [], provider = selectedProvider, store = tauriJsonStore, videoStore, progress, hold, onBack, autoPlay = false, textbook, followSources, sourceLoading, trackWatch = false, startAt: openAt, getEndNavigation }: PlayerProps) {
  const [scenes, setScenes] = useState<StreamedScene[]>([]);
  const [current, setCurrent] = useState<StreamedScene | null>(null);
  const drawnFilms = useRef(new Set<string>()); // films with a picture to show; narration waits for its own
  const [presentedFilm, setPresentedFilm] = useState<StreamedScene | null>(null);
  const [legacyPresented, setLegacyPresented] = useState(false);
  const [settledFilm, setSettledFilm] = useState<StreamedScene | null>(null); // the scene whose pictures are all done
  const recentFilms = useRef<StreamedScene[]>([]); // kept drawn, so going back is instant
  const dragging = useRef(false);
  const [stopped, setStopped] = useState<StreamedScene | null>(null); // the scene a drag along the seek bar stopped on
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [done, setDone] = useState(false);
  const generationPercent = useGenerationPercent(progress, done);
  const [tab, setTab] = useState<Tab | null>(null);
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  const [activeCp, setActiveCp] = useState<Checkpoint | null>(null);
  const [cpResults, setCpResults] = useState<Record<string, CheckpointResult>>({});
  const [threads, setThreads] = useState<Thread[]>([]);
  const [loadedThreads, setLoadedThreads] = useState<string>();
  const [activeThread, setActiveThread] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);
  const [cc, setCc] = useState(readCc);
  const captionPx = useStepPreference(captionSize);
  const quality = useVideoQuality();
  const [qualityStatus, setQualityStatus] = useState<{ sceneId: string; status: VideoQualityStatus }>();
  const [speed, setSpeed] = useState(readSpeed);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [quiz, setQuiz] = useState<Checkpoint[] | null>(null);
  const [quizAt, setQuizAt] = useState<string>();
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [idle, setIdle] = useState(false);
  const [overChrome, setOverChrome] = useState(false);
  // The first video ever explains its buttons, then starts.
  const [touring, setTouring] = useState(() => getTour().player);
  const waitForTour = useRef(touring);
  const localTime = useRef(0);
  const drawRef = useRef<((t: number) => void) | null>(null);
  const annotateRef = useRef<((a: Annotation[]) => void) | null>(null);
  const snapshotRef = useRef<((maxW?: number) => Promise<string | null>) | null>(null);
  const filmDrawRef = useRef<typeof drawRef.current>(null);
  const filmAnnotateRef = useRef<typeof annotateRef.current>(null);
  const filmSnapshotRef = useRef<typeof snapshotRef.current>(null);
  const filmVisibleRef = useRef<((t: number) => VisibleFilmItem[]) | null>(null);
  const annotate = (annotations: Annotation[]) => (currentRef.current?.film ? filmAnnotateRef : annotateRef).current?.(annotations);
  const shownCps = useRef(new Set<string>());
  const cpsRef = useRef<Checkpoint[]>([]);
  const resultsRef = useRef<Record<string, CheckpointResult>>({});
  const autoScene = useRef<number | null>(null); // scene whose checkpoints popped up by themselves (vs opened from the list)
  const currentRef = useRef<StreamedScene | null>(null);
  currentRef.current = current;
  const thumbsRef = useRef(thumbs);
  thumbsRef.current = thumbs;
  const scrubResume = useRef(false);
  const idleTimer = useRef(0);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const [hover, setHover] = useState<{ x: number; t: number; label: string } | null>(null);

  /** Auto-pop the next checkpoint after a scene: not one already shown this session or answered in an earlier one. */
  const showCheckpointAfter = useCallback((sceneIndex: number) => {
    const cp = cpsRef.current.find(c => c.afterScene === sceneIndex && !shownCps.current.has(c.id) && !resultsRef.current[c.id]);
    if (!cp) return false;
    shownCps.current.add(cp.id);
    autoScene.current = sceneIndex;
    queue.pause();
    setActiveCp(cp);
    return true;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Cache a small picture of a scene's last frame (checkpoint context). Only while the Stage shows that scene at its end. */
  const captureThumb = useCallback((sceneIndex: number) => {
    const sceneId = queue.sceneBeats[sceneIndex]?.sceneId, live = currentRef.current;
    if (sceneIndex < 0 || thumbsRef.current[sceneIndex] || !live || live.sceneId !== sceneId || localTime.current < live.timeline.totalSec - 0.2) return;
    void (live.film ? filmSnapshotRef : snapshotRef).current?.(THUMB_W).then(b64 => {
      if (b64) setThumbs(p => p[sceneIndex] ? p : { ...p, [sceneIndex]: `data:image/png;base64,${b64}` });
    }, () => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Checkpoints name pipeline scene numbers; skip cards shift queue positions, so remap (and drop checkpoints about skipped scenes).
  const rawCps = useRef<Checkpoint[]>([]);
  const skippedAt = useRef<number[]>([]);
  const applyCps = () => {
    const skipped = skippedAt.current;
    const items = rawCps.current.filter(c => !skipped.includes(c.afterScene)).map(c => ({ ...c, afterScene: c.afterScene + skipped.filter(i => i < c.afterScene).length }));
    cpsRef.current = items; setCheckpoints(items);
  };
  const recordPosition = useRef<(flush?: boolean) => void>(() => {});
  const back = onBack && (() => { recordPosition.current(true); onBack(); });
  const toCourse = getEndNavigation && (() => { recordPosition.current(true); getEndNavigation().backToCourse?.(); });
  const [queue] = useState(() => new SceneQueue<StreamedScene>({
    // Web Audio, not <audio>: per-element audio-session churn deadlocks WKWebView. <audio> only where there's no AudioContext (jsdom).
    createAudio: path => typeof AudioContext === "undefined" ? new Audio(audioSrc(path)) : bufferClock(audioSrc(path)),
    render: (data, t) => {
      localTime.current = t;
      setCurrent(prev => {
        if (prev?.sceneId !== data.sceneId) devlog(`render scene ${data.sceneId}`);
        return prev?.sceneId === data.sceneId ? prev : data;
      });
      if (data.film) {
        if (currentRef.current === data) filmDrawRef.current?.(t);
      } else {
        drawRef.current?.(t);
      }
      if (t < data.timeline.totalSec) return;
      // The scene's last frame: keep a thumbnail, and if playback ran into the end (not a seek), its checkpoint.
      const beats = queue.sceneBeats, i = beats.findIndex(b => b.sceneId === data.sceneId);
      captureThumb(i);
      if (i >= 0 && queue.playing && queue.time >= beats[i].offset + data.timeline.totalSec - 1e-6) queueMicrotask(() => showCheckpointAfter(i));
    },
    onChange: () => {
      if (!queue.playing && currentRef.current?.film && currentRef.current === queue.current) {
        filmDrawRef.current?.(localTime.current);
      }
      recordPosition.current();
      setTime(p => !queue.ended && Math.abs(p - queue.time) < 0.1 ? p : queue.time);
      setReachedEnd(queue.ended);
      setDuration(queue.duration);
      setPlaying(queue.playing);
      setBuffering(queue.buffering);
    },
    onError: e => { setError(plainError(e)); },
    ready: s => !s.film || drawnFilms.current.has(s.sceneId),
  }));
  const filmReady = (id: string, ready: boolean) => { if (ready) drawnFilms.current.add(id); else drawnFilms.current.delete(id); queue.refresh(); };

  // Each video gets a fresh AudioContext (swapped on the next click after this player closes).
  useEffect(() => { retireAudio(false); return () => retireAudio(); }, []);

  // Consume the stream: scenes go to the queue, checkpoints to state.
  useEffect(() => {
    let live = true;
    let it: AsyncIterator<PipelineEvent> | undefined;
    let played = false;
    let finished = false;
    let clean = true;
    const saved = trackWatch && videoId ? readWatchProgress(videoId) : undefined;
    const startAt = openAt ?? (saved?.watched ? 0 : saved?.position ?? 0);
    let waitingToResume = startAt > 0;
    let lastPosition = startAt;
    let lastDuration = saved?.duration;
    let watched = saved?.watched ?? false;
    let lastSave = 0;
    const record = (flush = false) => {
      if (!videoId || !trackWatch || waitingToResume || !queue.duration) return;
      const position = queue.time;
      const now = Date.now();
      const atWatched = finished && clean && position >= queue.duration * WATCHED_FRACTION && !watched;
      const changed = position !== lastPosition || (position > 0 && queue.duration !== lastDuration);
      if (!atWatched && (!changed || (!flush && now - lastSave < 2000))) return;
      const value = saveWatchProgress(videoId, position, queue.duration, finished && clean);
      watched = value.watched;
      lastPosition = position;
      lastDuration = queue.duration;
      lastSave = now;
    };
    const flush = () => record(true);
    window.addEventListener('pagehide', flush);
    recordPosition.current = record;
    // Delay autoplay only until the scene containing the saved time arrives.
    const resumeSaved = (position: number) => {
      queue.seek(position);
      waitingToResume = false;
      lastPosition = queue.time;
      if (autoPlay && !waitForTour.current) queue.play();
    };
    void Promise.resolve().then(async () => { // deferred so StrictMode's discarded effect can't abort the live stream
      if (!live) return;
      it = stream[Symbol.asyncIterator]();
      setScenes([]); setPresentedFilm(null); recentFilms.current = []; rawCps.current = []; skippedAt.current = []; setDone(false); setError(null); // a re-run (Fast Refresh, new stream) starts from an empty queue
      if (autoPlay && !waitingToResume && !waitForTour.current) queue.play();
      try {
        while (live) {
          const next = await it.next();
          if (!live) return;
          if (next.done) break;
          const ev = next.value;
          if (ev.type === "scene") {
            queue.enqueue(ev); setScenes(s => [...s, ev]); played = true;
            if (waitingToResume && queue.duration > startAt) resumeSaved(startAt);
          } else if (ev.type === "checkpoints") { rawCps.current = [...ev.items].sort((a, b) => a.afterScene - b.afterScene); applyCps(); }
          else if (ev.scope === "script") { clean = false; devlog(`script failed ${ev.sceneId}: ${ev.error.message}`); if (!played) setError(plainError(ev.error)); }
          else {
            clean = false;
            // Failed its retry too: a 2 s card takes the scene's place in the queue, so order and the audio clock stay consistent.
            devlog(`scene skipped ${ev.sceneId}: ${ev.error.message}`);
            skippedAt.current.push(Number(ev.sceneId.replace("scene-", "")) - 1);
            const card = skipScene(ev.sceneId);
            queue.enqueue(card); setScenes(s => [...s, card]); applyCps();
          }
        }
        finished = true;
      } catch (e) { if (live) setError(plainError(e)); }
      finally {
        if (live) {
          if (waitingToResume && played) resumeSaved(Math.min(startAt, Math.max(0, queue.duration - .1)));
          queue.finish(); setDone(true);
          if (!played) setError(s => s ?? "Couldn't build this video.");
        }
      }
    });
    return () => {
      live = false;
      window.removeEventListener('pagehide', flush);
      flush();
      recordPosition.current = () => {};
      queue.dispose();
      void it?.return?.().catch(() => {});
    };
  }, [stream, queue, autoPlay, videoId, trackWatch, openAt]);

  useEffect(() => { queue.setRate(speed); }, [queue, speed]);

  // A checkpoint can arrive after the final sound while the stream is still open.
  const finalScene = scenes.length - 1;
  const pendingFinalCheck = checkpoints.some(cp =>
    cp.afterScene === finalScene && !cpResults[cp.id] && !shownCps.current.has(cp.id));
  useEffect(() => {
    if (reachedEnd && pendingFinalCheck && !activeCp && !quiz) showCheckpointAfter(finalScene);
  }, [reachedEnd, pendingFinalCheck, activeCp, quiz, finalScene, showCheckpointAfter]);

  useEffect(() => {
    if (!videoId) return;
    let live = true;
    void threadStore(store).list(videoId).then(saved => {
      if (live) setThreads(current => [...current, ...saved.filter(thread => !current.some(t => t.id === thread.id))]);
    }, () => {}).finally(() => { if (live) setLoadedThreads(videoId); });
    results(store).get(videoId).then(saved => setCpResults(p => { const next = { ...saved, ...p }; resultsRef.current = next; return next; }), () => {});
    return () => { live = false; };
  }, [videoId, store]);
  /** Show and save one thread, newest first. An answer that arrives late leaves threads opened meanwhile alone. */
  const saveThread = (thread: Thread) => {
    setThreads(all => [thread, ...all.filter(x => x.id !== thread.id)]);
    if (videoId) void threadStore(store).put(videoId, thread).catch(() => {});
  };
  const saveResult = (id: string, r: CheckpointResult) => {
    const prev = resultsRef.current[id];
    if (r.skipped && prev && !prev.skipped) return; // skipping a retry never erases a real answer
    resultsRef.current = { ...resultsRef.current, [id]: r };
    setCpResults(resultsRef.current);
    if (!r.skipped) did("quiz");
    if (videoId) void results(store).put(videoId, id, r).catch(() => {});
  };

  const lines = useMemo(() => narrationLines(scenes), [scenes]);
  // Scene start times on the queue's clock (which holds a short gap between scenes); `duration` changes whenever a scene is enqueued.
  const offsets = useMemo(() => queue.sceneBeats.map(b => b.offset), [queue, scenes, duration]); // eslint-disable-line react-hooks/exhaustive-deps
  const cues = useMemo(() => captionCues(scenes, offsets), [scenes, offsets]);
  // Global end time of each arrived scene's timeline: where its checkpoints sit on the seek bar.
  const sceneEnds = useMemo(() => scenes.map((s, i) => (offsets[i] ?? 0) + s.timeline.totalSec), [scenes, offsets]);
  const cpTime = (cp: Checkpoint) => sceneEnds[cp.afterScene] as number | undefined;
  const isReady = (cp: Checkpoint) => cpTime(cp) !== undefined;
  const status = useMemo(() => Object.fromEntries(checkpoints.map(c => [c.id, statusOf(cpResults[c.id])])), [checkpoints, cpResults]);
  const answered = checkpoints.filter(c => status[c.id] === "right" || status[c.id] === "wrong").length;

  // The thumbnail for a checkpoint opened from the list: once the Stage shows its scene's end.
  useEffect(() => { if (activeCp) captureThumb(activeCp.afterScene); }, [activeCp, current, captureThumb]);

  const seek = (s: number) => { const t = Math.min(duration, Math.max(0, s)); queue.seek(t); setTime(t); };
  const pause = () => { queue.pause(); setPlaying(false); };
  const play = () => {
    annotate([]);
    if (activeCp) { // Play over an open card = skipping it (unless it was answered)
      if (!resultsRef.current[activeCp.id]) saveResult(activeCp.id, { response: "", correct: false, at: Date.now(), skipped: true });
      autoScene.current = null;
      setActiveCp(null);
    }
    if (duration > 0 && queue.time >= duration - 0.05 && !buffering) queue.seek(0);
    queue.play(); setPlaying(true);
  };
  const resume = (t: number) => { annotate([]); setActiveCp(null); queue.seek(resumeTime(queue.beatStarts, t)); setTime(queue.time); queue.play(); setPlaying(true); };

  /** Open a checkpoint on demand (list / marker): park on the last frame of its scene, paused. */
  const openCp = (cp: Checkpoint) => {
    const at = cpTime(cp);
    if (at === undefined) return;
    pause();
    shownCps.current.add(cp.id);
    autoScene.current = null;
    seek(Math.max(0, at - 0.05));
    setActiveCp(cp);
  };
  /** Continue after a checkpoint: the scene's next question, else on to the next scene (or stay put at the very end). */
  const continueCp = () => {
    setActiveCp(null);
    const auto = autoScene.current;
    autoScene.current = null;
    if (auto !== null && showCheckpointAfter(auto)) return;
    if (done && duration > 0 && queue.time >= duration - 0.2) return;
    const next = auto !== null ? queue.sceneBeats[auto + 1] : undefined;
    if (next) queue.seek(next.offset); // the card was the pause between scenes
    queue.play(); setPlaying(true);
  };
  const openQuiz = () => { pause(); setActiveCp(null); setSettingsOpen(false); setQuiz(checkpoints.filter(isReady)); };
  const jumpToScene = (i: number) => { setQuiz(null); setActiveCp(null); const b = queue.sceneBeats[i]; if (!b) return; seek(b.offset); queue.play(); setPlaying(true); };

  const send = async (question: string, threadId: string | null) => {
    pause();
    const t = threadId ? threads.find(x => x.id === threadId)?.t ?? queue.time : queue.time;
    const now = Date.now();
    let thread = threads.find(x => x.id === threadId);
    const base = thread ?? { id: newId("t"), videoId: videoId ?? "", t, sceneId: queue.current?.sceneId, title: question, messages: [] };
    thread = { ...base, messages: [...base.messages, { role: "user", text: question, at: now }] };
    saveThread(thread); setActiveThread(thread.id); setThinking(true);
    try {
      // What the student sees and hears right now: the live scene graph, its description, the line being said, and a frame.
      const live = isSkip(queue.current) ? undefined : queue.current;
      const filmObjects = live?.film ? filmVisibleRef.current?.(localTime.current) ?? [] : undefined;
      const filmDescription = filmObjects?.map(({ id, type, state }) =>
        `${id} (${type})${state ? `: ${state}` : ""}`.slice(0, 240)).join("\n").slice(0, 4000);
      const state = live && !live.film ? applyEventsAt(live.scene, live.timeline, localTime.current) : null;
      const context = buildTutorContext({
        objects: filmObjects ?? (live && state ? visibleObjects(live.scene, state) : []),
        transcript: transcriptUntil(lines, t), section, priorQuestions: threads.map(x => x.title),
        sceneDescription: filmDescription ?? (live && state ? describeScene(live.scene, state) : undefined),
        nowSaying: nowSayingAt(lines, t),
        currentPassages: currentPassageIds(scenes, t).flatMap(id => passages.find(p => p.id === id)?.markdown ?? []),
      });
      const image = (await (live?.film ? filmSnapshotRef : snapshotRef).current?.().catch(() => null)) ?? undefined;
      const r = await ask({ question, context, provider, history: base.messages, image });
      if (queue.current === live) annotate(r.annotations);
      thread = { ...thread, messages: [...thread.messages, { role: "tutor", text: r.answer, at: Date.now() }] };
    } catch (e) {
      devlog(`tutor failed ${String(e)}`);
      thread = { ...thread, messages: [...thread.messages, { role: "tutor", text: "I couldn't answer that just now. Try asking again.", at: Date.now() }] };
    }
    saveThread(thread); setThinking(false);
  };

  const generating = !done && !error && !!progress && progress.scenesTotal > 0 && progress.scenesReady < progress.scenesTotal;
  // Scene lengths are unknown until they arrive; reserve an estimated remainder by scene count.
  const playable = generating ? Math.min(scenes.length, progress.scenesReady) / progress.scenesTotal : 1;
  const barDuration = playable > 0 ? duration / playable : 0;
  const generationHint = generating ? `Generating… ${progress.scenesReady} of ${progress.scenesTotal} scenes` : "";

  // Hover preview on the seek bar: time under the cursor, or the marker it is near. Never seeks.
  const hoverMove = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (e.pointerType === "touch" || !duration || !r.width) return;
    const x = Math.min(r.width, Math.max(0, e.clientX - r.left)), t = Math.min(duration, x / r.width * barDuration);
    const nearCps = checkpoints.filter(c => { const at = cpTime(c); return at !== undefined && Math.abs(at / barDuration * r.width - x) < 8; });
    const nearCp = nearCps[0];
    const near = threads.find(th => Math.abs(th.t / barDuration * r.width - x) < 8);
    setHover({ x, t, label: nearCps.length > 1 ? `${nearCps.length} checkpoints` : nearCp ? `Checkpoint: ${nearCp.prompt}` : near ? near.title : "" });
  };
  const openTab = (t: Tab) => {
    if (t === "ask" && tab !== "ask") {
      pause();
      // Asking at another moment starts a new question; the old thread stays one tap away in the list.
      const th = threads.find(x => x.id === activeThread);
      if (th && (Math.abs(queue.time - th.t) > 3 || (th.sceneId && th.sceneId !== queue.current?.sceneId))) setActiveThread(null);
    }
    setTab(p => p === t ? null : t);
  };
  const toggleCc = () => setCc(v => { try { localStorage.setItem(CC_KEY, v ? "off" : "on"); } catch { /* fine */ } return !v; });
  const changeSpeed = (r: number) => { setSpeed(r); try { localStorage.setItem(SPEED_KEY, String(r)); } catch { /* fine */ } };
  const stepSpeed = (dir: 1 | -1) => setSpeed(s => {
    const r = SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, SPEEDS.indexOf(s) + dir))];
    try { localStorage.setItem(SPEED_KEY, String(r)); } catch { /* fine */ }
    return r;
  });
  const fullscreen = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
  const sceneIndex = current ? scenes.indexOf(current) : -1;
  const previousScene = sceneIndex > 0 ? scenes.slice(0, sceneIndex).reverse().find(s => !isSkip(s)) : undefined;
  const nextScene = sceneIndex >= 0 ? scenes[sceneIndex + 1] : undefined;
  const outgoingFilm = current?.film && presentedFilm !== current && presentedFilm && scenes.includes(presentedFilm)
    ? presentedFilm : null;
  // Dragging across the video passes many scenes: one is only drawn where the drag stops (or if it still is from before).
  const drawCurrent = !!current?.film && (!dragging.current || stopped === current || drawnFilms.current.has(current.sceneId));
  useEffect(() => {
    if (!dragging.current) return;
    const timer = setTimeout(() => setStopped(current), DRAG_REST_MS);
    return () => clearTimeout(timer);
  }, [current]);
  // One at a time: the scene on screen comes first, then the one after it.
  const nextFilm = (!current?.film || settledFilm === current) && nextScene?.film ? nextScene : null;
  const filmStages = scenes.filter(s => s.film && (s === outgoingFilm || (s === current && drawCurrent) || s === nextFilm || recentFilms.current.includes(s)));
  useEffect(() => {
    if (!current?.film) setPresentedFilm(null);
  }, [current]);
  // Developer mode: the scene on screen can be edited; edits stay in this player until they are saved to the video.
  const dev = useSyncExternalStore(subscribeKnobs, devOn);
  const [filmEdits, setFilmEdits] = useState<Record<string, FilmScene>>({});
  useEffect(() => {
    const film = current && (filmEdits[current.sceneId] ?? current.film);
    if (!dev || !film) return;
    const { sceneId } = current;
    offerScene({
      name: `Scene ${sceneIndex + 1}`, film, edited: film !== current.film, source: section, provider,
      show: next => setFilmEdits(({ [sceneId]: _old, ...rest }) => next ? { ...rest, [sceneId]: next } : rest),
      save: async next => {
        if (!videoId || !videoStore) throw new Error("This video isn't saved.");
        const bundle = await videoStore.load(videoId);
        if (!bundle.complete) throw new Error("Wait until the whole video is made, then save.");
        await videoStore.save({ ...bundle, scenes: bundle.scenes.map(s => s.sceneId === sceneId ? { ...s, film: next } : s) });
      },
    });
    return () => offerScene(null);
  }, [dev, current, sceneIndex, filmEdits, section, provider, videoId, videoStore]);
  const waiting = !current && !error;
  const pictureWaiting = !!current && !error && !isSkip(current)
    && (current.film ? presentedFilm !== current && !drawnFilms.current.has(current.sceneId) : !legacyPresented);
  const p = barDuration ? time / barDuration * 100 : 0;
  const toggle = playing ? pause : play;
  const canPlay = !!current && !error;

  // Chrome over the video: visible unless playing and idle; anything open or hovered keeps it up.
  const poke = useCallback(() => {
    setIdle(false);
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => setIdle(true), IDLE_MS);
  }, []);
  useEffect(() => { if (playing) poke(); }, [playing, poke]);
  useEffect(() => {
    window.addEventListener("keydown", poke, true);
    return () => { window.removeEventListener("keydown", poke, true); window.clearTimeout(idleTimer.current); };
  }, [poke]);
  const chromeHover = { onPointerEnter: () => setOverChrome(true), onPointerLeave: () => setOverChrome(false) };

  const parts: VideoPart[] = scenes.flatMap((s, i) => isSkip(s) ? [] : [{
    index: i, title: sceneTitle(s), time: offsets[i] ?? 0, thumbnail: thumbs[i], rewatch: () => jumpToScene(i),
  }]);
  const ended: EndedPlayback | undefined = reachedEnd && done && !pendingFinalCheck && !activeCp && !quiz && !hold && !error ? {
    kind: "ended",
    ...getEndNavigation?.(),
    replay: play,
    scenes: parts,
    ...(checkpoints.length ? { quiz: { right: checkpoints.filter(cp => status[cp.id] === "right").length, answered, total: checkpoints.length,
      missed: checkpoints.filter(cp => status[cp.id] === "wrong").map(cp => cp.afterScene), take: openQuiz } } : {}),
  } : undefined;
  // One burst when the video finishes; closing the quiz afterwards is not finishing again.
  const [celebrated, setCelebrated] = useState(false);
  useEffect(() => { if (!reachedEnd) setCelebrated(false); }, [reachedEnd]);
  const finished = !!ended;
  useEffect(() => { if (finished) setCelebrated(true); }, [finished]);
  useEffect(() => { if (playing) did("watch"); }, [playing]);
  const showTour = touring && canPlay && !pictureWaiting && !activeCp && !quiz && !ended && !hold;
  const endTour = () => { waitForTour.current = false; setTouring(false); setTour({ player: false }); if (autoPlay) play(); };
  const blocked = !!activeCp || !!quiz || showTour, covered = blocked && !showTour || !!ended;
  const chrome = !playing || !idle || overChrome || settingsOpen || covered || buffering || !canPlay;
  const glassOverFilm = chrome && playing && !buffering && canPlay && !!current?.film;
  useEffect(() => glassOverFilm ? dropGlassIfSlow() : undefined, [glassOverFilm]);
  useKeybinds({
    playPause: blocked ? undefined : () => { poke(); toggle(); },
    seekBack: blocked ? undefined : () => { poke(); seek(time - 10); },
    seekForward: blocked ? undefined : () => { poke(); seek(time + 10); },
    seekBack5: blocked ? undefined : () => { poke(); seek(time - 5); },
    seekForward5: blocked ? undefined : () => { poke(); seek(time + 5); },
    captions: showTour ? undefined : () => { poke(); toggleCc(); },
    speedDown: showTour ? undefined : () => { poke(); stepSpeed(-1); },
    speedUp: showTour ? undefined : () => { poke(); stepSpeed(1); },
    ask: blocked ? undefined : () => openTab("ask"),
    transcript: blocked ? undefined : () => openTab("sections"),
    textbook: !blocked && textbook ? () => openTab("textbook") : undefined,
    checks: !blocked && checkpoints.length ? () => openTab("checks") : undefined,
    closePanel: e => {
      if (showTour) { e.stopImmediatePropagation(); endTour(); }
      else if (quiz) { e.stopImmediatePropagation(); setQuiz(null); }
      else { setSettingsOpen(false); setTab(null); }
    },
    fullscreen: () => { void fullscreen(); },
    home: back,
  }, true, true);
  useEffect(() => { syncMenu({ player: true, blocked, textbook: !!textbook, checks: checkpoints.length > 0 }); },
    [blocked, textbook, checkpoints.length]);

  const keepPicture = useCallback((i: number, url: string) => setThumbs(p => p[i] ? p : { ...p, [i]: url }), []);
  const failedPictures = useScenePictures(scenes, thumbs, !playing && (tab === "sections" || covered), keepPicture);
  const sections = !scenes.length && !done && !error && !hold
    ? <ChalkPlaceholder shape="row" count={4} label="Loading video sections" className="m-3" />
    : <Sections scenes={scenes} offsets={offsets} current={sceneIndex} pictures={thumbs} loadingPictures={!playing} failedPictures={failedPictures}
    onOpen={i => { setActiveCp(null); seek(offsets[i] ?? 0); }} making={generationHint} />;
  const tools: [Tab, string, string, IconName][] = [
    ...(checkpoints.length ? [["checks", `Quiz, ${answered} of ${checkpoints.length} answered`, "Quiz", "quiz"] as [Tab, string, string, IconName]] : []),
    ["ask", "Chat", "Ask a question", "chat"],
    ...(textbook ? [["textbook", "Textbook", "Textbook", "book"] as [Tab, string, string, IconName]] : []),
    ["sections", "Sections", "Sections of this video", "sections"],
  ];
  const cpIndex = activeCp ? checkpoints.findIndex(c => c.id === activeCp.id) : -1;

  return (
    // overflow-clip, not hidden: a hidden box can still be scrolled by focus(), and the Ask box autofocusing while the panel
    // slid in scrolled the whole player sideways (the jagged jump on open).
    <main onPointerMove={e => {
      const previous = lastPointer.current;
      lastPointer.current = { x: e.clientX, y: e.clientY };
      // Content moving under a stationary cursor must not count as user activity.
      if (!previous || previous.x !== e.clientX || previous.y !== e.clientY) poke();
    }} onPointerDown={e => { lastPointer.current = { x: e.clientX, y: e.clientY }; poke(); }}
      onWheelCapture={poke} onTouchMoveCapture={poke} className={`relative flex h-screen overflow-clip bg-bg ${chrome ? "" : "cursor-none"}`}>
      {/* Video column: the 16:9 box letterboxed in it; header and controls pinned to the column's top/bottom (the window's),
          not the video's. The side panel docks beside the column at lg+, floats over it below. */}
      <div inert={showTour} className="relative min-w-0 flex-1 [container-type:size] [--player-controls:4.5rem]" style={captionLayout(captionPx, cc)}>
        <div className="absolute inset-x-0 top-0 bottom-[calc(var(--player-controls)+var(--caption-band))] grid place-items-center">
        <div data-testid="frame" data-chrome={chrome ? "shown" : "hidden"}
          className="player-frame relative" data-film={!!current?.film || undefined}>
          <div data-testid="video" className="relative aspect-video w-full overflow-hidden bg-bg">
            {isSkip(current) && <SkipCard />}
            {current && !current.film && !isSkip(current) && <Stage previous={previousScene?.film ? undefined : previousScene} scene={current.scene} timeline={current.timeline} drawRef={drawRef} annotateRef={annotateRef} timeRef={localTime} snapshotRef={snapshotRef} onReady={setLegacyPresented} />}
            {filmStages.map(s => s.film && <FilmStage key={s.sceneId} film={filmEdits[s.sceneId] ?? s.film}
              quality={quality} hidden={s !== current && s !== outgoingFilm} keep={s !== current && s !== nextFilm} isPlaying={() => queue.playing && !queue.buffering} onReady={ready => filmReady(s.sceneId, ready)}
              {...(s === current ? {
                drawRef: filmDrawRef, annotateRef: filmAnnotateRef, timeRef: localTime,
                snapshotRef: filmSnapshotRef, visibleRef: filmVisibleRef,
                onQuality: status => setQualityStatus({ sceneId: s.sceneId, status }),
                onPresented: () => {
                  recentFilms.current = [s, ...recentFilms.current.filter(x => x !== s)].slice(0, 1 + (KEPT[quality] ?? 0));
                  setPresentedFilm(s); captureThumb(sceneIndex);
                },
                onSettled: () => setSettledFilm(s),
                onError: (err: unknown) => { queue.pause(); setError(plainError(err)); filmReady(s.sceneId, true); }, // Resume still plays the narration
              } : {})} />)}
            {hold && (waiting || (buffering && !activeCp)) && <div role="status" className="absolute inset-0 z-[4] grid place-items-center bg-black/60 p-6 text-center">
              <div><p className="max-w-[46ch] text-fg/90">{hold.text}</p>
                {hold.action && <button type="button" onClick={hold.action.run} className="mt-3 rounded-full bg-surface-2 px-4.5 py-2 hover:bg-surface-3">{hold.action.label}</button>}</div>
            </div>}
            {!hold && waiting && <Loading percent={generationPercent} progress={progress} message={progress || !videoId ? undefined : "Opening video"} />}
            {!hold && !error && (buffering || pictureWaiting) && current && !activeCp &&
              <Loading percent={generationPercent} progress={progress} compact message={progress ? undefined : "Loading video"} />}
            {error && <div className="absolute inset-0 grid place-items-center p-6 text-center">
              <div><p role="alert" className="text-muted">{error}</p>
                {current && <button type="button" onClick={() => { setError(null); play(); }} className="mt-3 mr-2 rounded-full bg-surface-2 px-4.5 py-2 hover:bg-surface-3">Resume</button>}
                <button type="button" onClick={askReport} className="mt-3 rounded-full px-4.5 py-2 text-muted hover:bg-surface-2">Report a problem</button></div>
            </div>}
            {canPlay && !covered && !(hold && buffering) && <button type="button"
              aria-label={playing ? "Pause video" : "Play video"} onClick={toggle}
              className="absolute inset-0 z-[3] grid place-items-center focus-visible:-outline-offset-4">
              {!playing && !buffering && !pictureWaiting && !showTour && <span className="play-glass grid size-[72px] place-items-center rounded-full text-fg">
                <Icon icon="play" size={30} className="translate-x-0.5" /></span>}
            </button>}
          </div>

        </div>

        </div>
        {cc && <Captions cues={covered ? [] : cues} time={time} />}
        {activeCp && <CheckpointCard key={activeCp.id} checkpoint={activeCp} index={cpIndex} total={checkpoints.length} provider={provider}
          onResult={r => saveResult(activeCp.id, r)} onContinue={continueCp} onWatchAgain={() => { autoScene.current = null; jumpToScene(activeCp.afterScene); }}
          onAskAbout={q => { setActiveCp(null); autoScene.current = null; setTab("ask"); setActiveThread(null); void send(q, null); }} />}
        {quiz && <Quiz checkpoints={quiz} provider={provider} parts={parts} onAt={setQuizAt} onResult={saveResult} onClose={() => setQuiz(null)} />}
        {ended && <EndScreen title={title} state={ended} />}
        {celebrated && <Confetti />}

      <header data-hidden={!chrome || undefined} data-tauri-drag-region data-panel={!!tab || undefined} className="chrome pl-top">
        <div {...chromeHover} data-tauri-drag-region className="pl-pill pl-pill-close">
          <button type="button" aria-label="Back" title={course ? `Back to ${course.name}` : "Back"} onClick={back} className={iconBtn}><Icon icon="close" /></button>
        </div>
        <h1 {...chromeHover} data-tauri-drag-region className="round pl-pill pl-pill-title" style={colorStyle(course?.color)}>
          {course && toCourse ? <button type="button" aria-label={title} title={`Go to ${course.name}`} onClick={toCourse}><CourseDrawing drawing={courseDrawing(course.name, course.emoji)} size={18} stroke={3} /><span className="truncate">{title}</span></button>
            : <span title={title}><span className="truncate">{title}</span></span>}</h1>
        {tab ? <span /> : <div {...chromeHover} className="pl-pill">
          {tools.map(([id, label, title, icon]) => <button key={id} type="button" data-tour={id} aria-label={label} aria-pressed={tab === id} title={title} onClick={() => openTab(id)} className={iconBtn}><Icon icon={icon} size={21} /></button>)}
        </div>}
      </header>
      <div data-hidden={!chrome || covered || undefined} inert={covered} {...chromeHover} className="chrome scrim-bottom pointer-events-none absolute inset-x-0 bottom-0 z-20 px-2 pt-10 pb-1.5 sm:px-3">
        <div className="group pointer-events-auto relative" onPointerMove={hoverMove} onPointerLeave={() => setHover(null)}>
          {hover && <span role="tooltip" data-testid="scrub-preview" className="pointer-events-none absolute bottom-full left-0 z-10 mb-1 max-w-[20rem] truncate whitespace-nowrap glass rounded-lg px-2 py-1 text-xs text-fg"
            style={{ transform: `translateX(${hover.x}px) translateX(-50%)` }}>{clock(hover.t)}{(hover.label || generationHint) && `, ${hover.label || generationHint}`}</span>}
          <div className="pointer-events-none absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-fg/25 transition-transform duration-150 ease-out group-hover:scale-y-150">
            {generating && <div aria-hidden data-testid="seek-generating" className="seek-generating absolute inset-y-0 right-0 overflow-hidden" style={{ width: `${(1 - playable) * 100}%` }} />}
            <div aria-hidden data-testid="seek-playable" className="absolute inset-y-0 left-0 bg-fg/30" style={{ width: `${playable * 100}%` }} />
            <div className="relative h-full w-full origin-left bg-pick" style={{ transform: `scaleX(${p / 100})` }} />
          </div>
          <span aria-hidden className="pointer-events-none absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-pick" style={{ left: `${p}%` }} />
          <input type="range" aria-label="Seek" aria-valuetext={`${clock(time)} of ${clock(duration)}`} min={0} max={duration || 0} step="any" value={time}
            // Drag = pause once, seek silently, play once on release. play/pause/seek per input event deadlocks WebKit's AVFoundation media stack.
            onPointerDown={() => { dragging.current = true; scrubResume.current = queue.playing; queue.pause(); }}
            onPointerUp={() => { dragging.current = false; setStopped(queue.current ?? null); if (scrubResume.current) { scrubResume.current = false; queue.play(); } }}
            onChange={e => seek(Number(e.target.value))} className="scrubber relative block h-6" style={{ width: `${playable * 100}%` }} />
          {duration > 0 && threads.map(th => <button key={th.id} type="button" aria-label={`Question at ${clock(th.t)}: ${th.title}`} title={th.title}
            onClick={() => { setActiveThread(th.id); setTab("ask"); seek(th.t); }}
            className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black bg-fg" style={{ left: `${Math.min(100, th.t / barDuration * 100)}%` }} />)}
          {/* One diamond per scene end (its checkpoints share that moment): hollow = something left, filled = all right. */}
          {duration > 0 && [...new Set(checkpoints.map(c => c.afterScene))].map(sceneI => {
            const group = checkpoints.flatMap((cp, i) => cp.afterScene === sceneI ? [{ cp, n: i + 1 }] : []);
            const at = cpTime(group[0].cp);
            if (at === undefined) return null;
            const ss = group.map(g => status[g.cp.id]);
            const s = ss.every(x => x === "right") ? "right" : ss.includes("upcoming") ? "upcoming" : ss.includes("wrong") ? "wrong" : "skipped";
            const target = group.find(g => status[g.cp.id] === "upcoming") ?? group[0];
            const label = group.length > 1 ? `Checkpoints ${group[0].n}–${group[group.length - 1].n} at ${clock(at)}` : `Checkpoint ${group[0].n} at ${clock(at)}`;
            return <button key={sceneI} type="button" aria-label={label} title={group.map(g => g.cp.prompt).join("\n")} onClick={() => openCp(target.cp)}
              className={`absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] border-2 transition-transform hover:scale-125 ${
                s === "right" ? "border-black bg-fg" : s === "wrong" ? "border-fg bg-black" : s === "skipped" ? "border-fg/50 bg-black" : "border-fg bg-black"}`}
              style={{ left: `${Math.min(100, at / barDuration * 100)}%` }} />;
          })}
        </div>
        <div className="pointer-events-auto flex items-center gap-0.5 text-sm text-fg/80 tabular-nums">
          <button type="button" aria-label={playing ? "Pause" : "Play"} title={playing ? "Pause" : "Play"} data-tour="play" disabled={!canPlay} onClick={toggle} className={iconBtn}>
            <Icon icon={playing ? "pause" : "play"} /></button>
          <button type="button" aria-label="Back 10 seconds" title="Back 10 seconds" disabled={!canPlay} onClick={() => seek(time - 10)} className={iconBtn}><Icon icon="back10" /></button>
          <button type="button" aria-label="Forward 10 seconds" title="Forward 10 seconds" disabled={!canPlay} onClick={() => seek(time + 10)} className={iconBtn}><Icon icon="forward10" /></button>
          <span title={generationHint || undefined} className="ml-1 whitespace-nowrap">{clock(time)} <span className="text-fg/50">/ {clock(duration)}</span></span>
          <div className="ml-auto flex items-center gap-0.5">
            <button type="button" data-tour="captions" aria-label="Captions" aria-pressed={cc} title="Captions" onClick={toggleCc} className={iconBtn}><Icon icon="captions" /></button>
            <div data-tour="settings"><PlayerSettings open={settingsOpen} onOpenChange={setSettingsOpen} speed={speed} onSpeed={changeSpeed} className={iconBtn}
              quality={current?.film && { status: qualityStatus?.sceneId === current.sceneId && qualityStatus.status.requested === quality ? qualityStatus.status : undefined }} /></div>
            <button type="button" aria-label="Toggle fullscreen" title="Fullscreen" onClick={fullscreen} className={iconBtn}><Icon icon="fullscreen" size={20} /></button>
          </div>
        </div>
      </div>
      </div>

      {tab && <SidePanel tab={tab} onTab={setTab} onClose={() => setTab(null)} time={time} sections={sections} threads={threads} activeThread={activeThread}
        onSelectThread={setActiveThread} onSend={send} thinking={thinking} threadsLoading={!!videoId && loadedThreads !== videoId} onSeek={seek} onResume={resume}
        textbook={sourceLoading && textbook
          ? <ChalkPlaceholder label="Loading source" shape={isOfficeSource(textbook.pdfPath) || isPhotoSource(textbook.pdfPath) ? "line" : "page"} count={isOfficeSource(textbook.pdfPath) || isPhotoSource(textbook.pdfPath) ? 4 : 1} className="m-3" />
          : followSources?.length
          ? <SourceFollow sources={followSources} scenes={scenes} time={time} />
          : textbook ? ((isOfficeSource(textbook.pdfPath) || isPhotoSource(textbook.pdfPath))
          ? <TextSource passages={passages} scenes={scenes} time={time} transcribed={isPhotoSource(textbook.pdfPath)} />
          : <Textbook source={textbook} scenes={scenes} time={time} />) : undefined}
        checks={checkpoints.length ? <Checks checkpoints={checkpoints} status={status} active={quiz ? quizAt : activeCp?.id} taking={!!quiz} onOpen={cp => { setQuiz(null); openCp(cp); }} isReady={isReady} onQuiz={openQuiz} complete={done} /> : undefined} />}
      {showTour && <PlayerTour onDone={endTour} />}
      <div className="chrome pl-window" data-panel={!!tab || undefined} data-hidden={(!chrome && !tab) || undefined}><WindowButtons /></div>
    </main>
  );
}
