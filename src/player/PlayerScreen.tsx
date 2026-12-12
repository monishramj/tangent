import { lazy, Suspense, useCallback, useLayoutEffect, useEffect, useMemo, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { ArrowLeft02Icon, BookOpen01Icon, BubbleChatIcon, CheckListIcon, ClosedCaptionIcon, FullScreenIcon, GoBackward10SecIcon, GoForward10SecIcon, PauseIcon, PlayIcon, TextAlignLeftIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import useKeybinds from "@/hooks/useKeybinds";
import { syncMenu } from "@/menu";
import Menu from "@/components/ui/Menu";
import Icon from "@/components/Icon";
import type { LLMProvider } from "@/llm/provider";
import { selectedProvider } from "@/llm/registry";
import type { PipelineEvent, Progress } from "@/pipeline/streamVideo";
import type { Checkpoint } from "@/gen/checkpoints";
import { tauriJsonStore, threads as threadStore, newId, type JsonStore, type Thread } from "@/storage/store";
import { displayedFrame } from "@motion/stage/board";
import { describeScene, visibleObjects } from "@motion/stage/describe";
import { ask, buildTutorContext, resumeTime } from "@/tutor/tutor";
import { currentPassageIds } from "@/tutor/glue";
import type { Passage } from "@/follow/types";
import { narrationLines, nowSayingAt, transcriptUntil } from "@/tutor/narration";
import { plainError } from "@/plainError";
import { devlog } from "@/devlog";
import { DEFAULT_GAP_SEC, SceneQueue } from "@motion/player/queue";
import { bufferClock, retireAudio, unlockAudioOnGesture } from "@motion/player/bufferClock";
import SidePanel, { type Tab } from "./SidePanel";
import Loading, { useGenerationPercent } from "./Loading";
import Textbook from "./Textbook";
import TextSource from "./TextSource";
import SourceFollow, { type FollowSource } from "./SourceFollow";
import { isPhotoSource } from "@/gen/transcribe";
import type { TextbookSource } from "@/follow/types";
import { isOfficeSource } from "@/storage/library";
import Captions, { captionCues } from "./Captions";
import Checks, { type CheckStatus } from "./Checks";
import CheckpointCard, { results, type CheckpointResult } from "./CheckpointCard";
import Quiz from "./Quiz";
import SkipCard, { isSkip, skipScene } from "./skipCard";
import "./seek.css";

// Keep Pixi and the full lesson icon catalog off the library startup path.
const loadStage = () => import("@/Stage");
const Stage = lazy(loadStage);

type StreamedScene = Extract<PipelineEvent, { type: "scene" }>;
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const iconBtn = "relative grid size-10 shrink-0 place-items-center rounded-full text-fg/80 transition-colors hover:bg-fg/15 hover:text-fg disabled:opacity-40 disabled:hover:bg-transparent aria-pressed:bg-fg/15 aria-pressed:text-fg aria-expanded:bg-fg/15";
// Absolute filesystem paths (sidecar WAVs, saved bundles) go through the asset protocol; URLs pass through.
const audioSrc = (p: string) => p.startsWith("/") && "__TAURI_INTERNALS__" in window ? convertFileSrc(p) : p;
const CC_KEY = "tangent.cc";
// The Home "Make video" click (same document) is the gesture that lets the shared AudioContext run later.
if (typeof window !== "undefined" && typeof AudioContext !== "undefined") unlockAudioOnGesture();
const readCc = () => { try { return localStorage.getItem(CC_KEY) !== "off"; } catch { return true; } };
export const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
const SPEED_KEY = "tangent.speed";
const readSpeed = () => { try { const v = Number(localStorage.getItem(SPEED_KEY)); return SPEEDS.includes(v) ? v : 1; } catch { return 1; } };
const statusOf = (r?: CheckpointResult): CheckStatus => !r ? "upcoming" : r.skipped ? "skipped" : r.correct ? "right" : "wrong";
export const IDLE_MS = 2500; // playing + no pointer/key activity this long → the chrome fades out
const THUMB_W = 480;

export type PlayerProps = {
  stream: AsyncIterable<PipelineEvent>;
  title: string;
  kicker?: string;
  videoId?: string; // threads + checkpoint results persist under this id
  passages?: Passage[];
  section?: string; // source markdown for the tutor
  provider?: LLMProvider;
  store?: JsonStore;
  progress?: Progress;
  onRetry?: () => void;
  onBack?: () => void;
  autoPlay?: boolean;
  initialError?: string;
  textbook?: TextbookSource;
  /** More than one source: the textbook panel follows the beat's source. */
  followSources?: FollowSource[];
};

export default function PlayerScreen({ stream, title, kicker = "Tangent", videoId, section = "", passages = [], provider = selectedProvider, store = tauriJsonStore, progress, onRetry, onBack, autoPlay = false, initialError, textbook, followSources }: PlayerProps) {
  const [scenes, setScenes] = useState<StreamedScene[]>([]);
  const [current, setCurrent] = useState<StreamedScene | null>(null);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [done, setDone] = useState(false);
  const generationPercent = useGenerationPercent(progress, done);
  const [tab, setTab] = useState<Tab | null>(null);
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  const [activeCp, setActiveCp] = useState<Checkpoint | null>(null);
  const [cpResults, setCpResults] = useState<Record<string, CheckpointResult>>({});
  useEffect(() => { void loadStage().catch(() => {}); }, []);
  const [savedThreads, setThreads] = useState<Thread[]>([]);
  const [activeThread, setActiveThread] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);
  const [cc, setCc] = useState(readCc);
  const [speed, setSpeed] = useState(readSpeed);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [quiz, setQuiz] = useState<Checkpoint[] | null>(null);
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [idle, setIdle] = useState(false);
  const [overChrome, setOverChrome] = useState(false);
  const localTime = useRef(0);
  const gifReadyRef = useRef(new Set<string>());
  const drawRef = useRef<((t: number) => void) | null>(null);
  const [markedReply, setMarkedReply] = useState<number | null>(null);
  const writes = useRef<Promise<Thread[]>>(Promise.resolve([]));
  const threads = useMemo(() => savedThreads.map(th => {
    // Old bundles stored a global time including the original 600 ms holds.
    const gap = th.gapSec ?? .6;
    if (gap === DEFAULT_GAP_SEC) return th;
    const index = scenes.findIndex(s => s.sceneId === th.sceneId);
    return index < 0 ? th : { ...th, t: th.t + index * (DEFAULT_GAP_SEC - gap), gapSec: DEFAULT_GAP_SEC };
  }), [savedThreads, scenes]);
  const snapshotRef = useRef<((maxW?: number) => Promise<string | null>) | null>(null);
  const shownCps = useRef(new Set<string>());
  const cpsRef = useRef<Checkpoint[]>([]);
  const resultsRef = useRef<Record<string, CheckpointResult>>({});
  const autoScene = useRef<number | null>(null); // scene whose checkpoints popped up by themselves (vs opened from the list)
  const currentRef = useRef<StreamedScene | null>(null);
  const requested = useRef<StreamedScene | null>(null);
  // Only a committed Stage can consume its local clock. During a queue handoff the
  // existing renderer still belongs to the outgoing scene, even at t = 0.
  useLayoutEffect(() => { currentRef.current = current; }, [current]);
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
    void snapshotRef.current?.(THUMB_W).then(b64 => {
      if (b64) setThumbs(p => p[sceneIndex] ? p : { ...p, [sceneIndex]: `data:image/png;base64,${b64}` });
    }, () => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // A skip card occupies the failed scene’s slot. Later scene numbers stay unchanged during live playback.
  const rawCps = useRef<Checkpoint[]>([]);
  const skippedAt = useRef<number[]>([]);
  const applyCps = () => {
    const skipped = skippedAt.current;
    const items = rawCps.current.filter(c => !skipped.includes(c.afterScene));
    cpsRef.current = items; setCheckpoints(items);
  };
  const [queue] = useState(() => new SceneQueue<StreamedScene>({
    // Web Audio, not <audio>: per-element audio-session churn deadlocks WKWebView. <audio> only where there's no AudioContext (jsdom).
    createAudio: path => typeof AudioContext === "undefined" ? new Audio(audioSrc(path)) : bufferClock(audioSrc(path)),
    render: (data, t) => {
      localTime.current = t;
      if (requested.current !== data) {
        requested.current = data;
        devlog(`render scene ${data.sceneId}`);
        setCurrent(data);
      }
      if (currentRef.current === data) drawRef.current?.(t);
      if (t < data.timeline.totalSec) return;
      // The scene's last frame: keep a thumbnail, and if playback ran into the end (not a seek), its checkpoint.
      const beats = queue.sceneBeats, i = beats.findIndex(b => b.sceneId === data.sceneId);
      captureThumb(i);
      if (i >= 0 && queue.playing && queue.time >= beats[i].offset + data.timeline.totalSec - 1e-6) queueMicrotask(() => showCheckpointAfter(i));
    },
    onChange: () => {
      setTime(p => Math.abs(p - queue.time) < 0.1 ? p : queue.time);
      setDuration(queue.duration);
      setPlaying(queue.playing);
      setBuffering(queue.buffering);
    },
    onError: e => { setError(plainError(e)); },
  }));

  // Each video gets a fresh AudioContext (swapped on the next click after this player closes).
  useEffect(() => { retireAudio(false); return () => retireAudio(); }, []);

  // Consume the stream: scenes go to the queue, checkpoints to state.
  useEffect(() => {
    let live = true;
    let it: AsyncIterator<PipelineEvent> | undefined;
    let played = false;
    void Promise.resolve().then(async () => { // deferred so StrictMode's discarded effect can't abort the live stream
      if (!live) return;
      it = stream[Symbol.asyncIterator]();
      setScenes([]); rawCps.current = []; skippedAt.current = []; setDone(false); setError(initialError ?? null); // a re-run (Fast Refresh, new stream) starts from an empty queue
      if (autoPlay) queue.play();
      try {
        while (live) {
          const next = await it.next();
          if (!live) return;
          if (next.done) break;
          const ev = next.value;
          if (ev.type === "scene") { queue.enqueue(ev); setScenes(s => [...s, ev]); played = true; }
          else if (ev.type === "checkpoints") { rawCps.current = [...ev.items].sort((a, b) => a.afterScene - b.afterScene); applyCps(); }
          else if (ev.scope === "script") { devlog(`script failed ${ev.sceneId}: ${ev.error.message}`); if (!played) setError(plainError(ev.error)); }
          else {
            // Failed its retry too: a 2 s card takes the scene's place in the queue, so order and the audio clock stay consistent.
            devlog(`scene skipped ${ev.sceneId}: ${ev.error.message}`);
            skippedAt.current.push(Number(ev.sceneId.replace("scene-", "")) - 1);
            const card = skipScene(ev.sceneId);
            queue.enqueue(card); setScenes(s => [...s, card]); applyCps();
          }
        }
      } catch (e) { if (live) setError(plainError(e)); }
      finally { if (live) { queue.finish(); setDone(true); if (!played) setError(s => s ?? "Couldn't build this video."); } }
    });
    return () => { live = false; queue.dispose(); void it?.return?.().catch(() => {}); };
  }, [stream, queue, autoPlay]);

  useEffect(() => { queue.setRate(speed); }, [queue, speed]);

  // End of the whole video: the last checkpoints.
  useEffect(() => {
    if (done && !playing && !buffering && duration > 0 && time >= duration - 0.15) showCheckpointAfter(queue.sceneBeats.length - 1);
  }, [done, playing, buffering, time, duration, showCheckpointAfter, queue]);

  useEffect(() => {
    if (!videoId) return;
    let live = true;
    writes.current = threadStore(store).list(videoId);
    writes.current.then(saved => {
      if (live) setThreads(current => [...current, ...saved.filter(th => !current.some(c => c.id === th.id))]);
    }, () => {});
    results(store).get(videoId).then(saved => setCpResults(p => { const next = { ...saved, ...p }; resultsRef.current = next; return next; }), () => {});
    return () => { live = false; };
  }, [videoId, store]);
  const saveThread = (thread: Thread) => {
    // A fast first question can precede the disk read. Merge each turn into the
    // last saved list so that delayed reads and answers never erase other threads.
    const merge = (list: Thread[]) => [thread, ...list.filter(th => th.id !== thread.id)];
    setThreads(merge);
    if (!videoId) return;
    writes.current = writes.current.catch(() => threadStore(store).list(videoId)).then(async saved => {
      const next = merge(saved);
      await threadStore(store).save(videoId, next).catch(e => devlog("Saving question failed " + String(e)));
      return next;
    });
    void writes.current.catch(e => devlog("Loading questions failed " + String(e)));
  };
  const saveResult = (id: string, r: CheckpointResult) => {
    const prev = resultsRef.current[id];
    if (r.skipped && prev && !prev.skipped) return; // skipping a retry never erases a real answer
    resultsRef.current = { ...resultsRef.current, [id]: r };
    setCpResults(resultsRef.current);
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
    if (activeCp) { // Play over an open card = skipping it (unless it was answered)
      if (!resultsRef.current[activeCp.id]) saveResult(activeCp.id, { response: "", correct: false, at: Date.now(), skipped: true });
      autoScene.current = null;
      setActiveCp(null);
    }
    if (duration > 0 && queue.time >= duration - 0.05 && !buffering) queue.seek(0);
    queue.play(); setPlaying(true);
  };
  const resume = (t: number) => { setActiveCp(null); queue.seek(resumeTime(queue.beatStarts, t)); setTime(queue.time); queue.play(); setPlaying(true); };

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
  const openQuiz = () => { pause(); setActiveCp(null); setSpeedOpen(false); setQuiz(checkpoints.filter(isReady)); };
  const jumpToScene = (i: number) => { setQuiz(null); const b = queue.sceneBeats[i]; if (!b) return; seek(b.offset); queue.play(); setPlaying(true); };

  const active = threads.find(th => th.id === activeThread);
  const marked = markedReply === null ? active?.messages.slice(-1)[0] : active?.messages.find(m => m.at === markedReply && m.role === "tutor");
  const onFrame = active && !playing && tab === "ask" && Math.abs(time - active.t) < .12 &&
    (!active.sceneId || active.sceneId === current?.sceneId);
  const marks = onFrame ? marked?.annotations : undefined;
  const selectThread = (id: string | null) => {
    pause();
    setActiveThread(id); setMarkedReply(null);
    const th = threads.find(t => t.id === id);
    if (th) seek(th.t);
  };
  const send = async (question: string, threadId: string | null) => {
    pause();
    if (thinking) return;
    const t = threads.find(x => x.id === threadId)?.t ?? queue.time;
    if (threadId && Math.abs(queue.time - t) > .001) seek(t);
    setMarkedReply(null);
    const now = Date.now();
    let thread = threads.find(x => x.id === threadId);
    const base = thread ?? { id: newId("t"), videoId: videoId ?? "", t, gapSec: DEFAULT_GAP_SEC, sceneId: queue.current?.sceneId, title: question, messages: [] };
    thread = { ...base, messages: [...base.messages, { role: "user", text: question, at: now }] };
    saveThread(thread); setActiveThread(thread.id); setThinking(true);
    try {
      // What the student sees and hears right now: the live scene graph, its description, the line being said, and a frame.
      const live = isSkip(queue.current) ? undefined : queue.current;
      const state = live ? displayedFrame(live.scene, live.timeline, localTime.current, gifReadyRef.current) : null;
      const context = buildTutorContext({
        objects: live && state ? visibleObjects(live.scene, state) : [],
        transcript: transcriptUntil(lines, t), section, priorQuestions: [],
        sceneDescription: live && state ? describeScene(live.scene, state) : undefined,
        nowSaying: nowSayingAt(lines, t),
        currentPassages: currentPassageIds(scenes, t).flatMap(id => passages.find(p => p.id === id)?.markdown ?? []),
      });
      // A follow-up already has the paused scene description. Attach pixels for
      // new questions and explicit visual requests, never from another scene.
      const needsFrame = !threadId || /\b(?:screen|picture|here|draw|point|show|diagram|graph|image)\b/i.test(question);
      const image = needsFrame && live && currentRef.current === live
        ? await snapshotRef.current?.(896).catch(() => null) ?? undefined : undefined;
      const r = await ask({ question, context, provider, history: base.messages, image });
      thread = { ...thread, messages: [...thread.messages, { role: "tutor", text: r.answer, at: Date.now(), ...(r.annotations.length ? { annotations: r.annotations } : {}) }] };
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
    setHover({ x, t, label: nearCps.length > 1 ? `${nearCps.length} checkpoints` : nearCp ? `Checkpoint · ${nearCp.prompt}` : near ? near.title : "" });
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
  const waiting = !current && !error;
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
  const chrome = !playing || !idle || overChrome || speedOpen || !!activeCp || buffering || !canPlay;
  const chromeHover = { onPointerEnter: () => setOverChrome(true), onPointerLeave: () => setOverChrome(false) };

  const blocked = !!activeCp || !!quiz;
  useKeybinds({
    playPause: blocked ? undefined : () => { poke(); toggle(); },
    seekBack: blocked ? undefined : () => { poke(); seek(time - 10); },
    seekForward: blocked ? undefined : () => { poke(); seek(time + 10); },
    seekBack5: blocked ? undefined : () => { poke(); seek(time - 5); },
    seekForward5: blocked ? undefined : () => { poke(); seek(time + 5); },
    captions: () => { poke(); toggleCc(); },
    speedDown: () => { poke(); stepSpeed(-1); },
    speedUp: () => { poke(); stepSpeed(1); },
    ask: blocked ? undefined : () => openTab("ask"),
    transcript: blocked ? undefined : () => openTab("transcript"),
    textbook: !blocked && textbook ? () => openTab("textbook") : undefined,
    checks: !blocked && checkpoints.length ? () => openTab("checks") : undefined,
    closePanel: e => {
      if (quiz) { e.stopImmediatePropagation(); setQuiz(null); }
      else { setSpeedOpen(false); setTab(null); }
    },
    fullscreen: () => { void fullscreen(); },
    home: onBack,
  }, true, true);
  useEffect(() => { syncMenu({ player: true, blocked, textbook: !!textbook, checks: checkpoints.length > 0 }); },
    [blocked, textbook, checkpoints.length]);

  const cpIndex = activeCp ? checkpoints.findIndex(c => c.id === activeCp.id) : -1;
  const fmtSpeed = (r: number) => `${r}×`;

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
      <div className="relative grid min-w-0 flex-1 place-items-center [container-type:size]">
        <div data-testid="frame" data-chrome={chrome ? "shown" : "hidden"}
          className="relative" style={{ width: "min(100cqw, calc(100cqh * 16 / 9))" }}>
          <div data-testid="video" onClick={canPlay && !activeCp ? toggle : undefined}
            className={`relative aspect-video w-full overflow-hidden bg-bg ${canPlay && !activeCp ? "cursor-pointer" : ""}`}>
            {isSkip(current) && <SkipCard />}
            {current && !isSkip(current) && <Suspense fallback={<Loading compact />}><Stage gifReadyRef={gifReadyRef} scene={current.scene} timeline={current.timeline} drawRef={drawRef} annotations={marks} timeRef={localTime} snapshotRef={snapshotRef} /></Suspense>}
            {waiting && <Loading percent={generationPercent} progress={progress} />}
            {buffering && current && !activeCp && <Loading percent={generationPercent} progress={progress} compact />}
            {error && <div className="absolute inset-0 grid place-items-center p-6 text-center">
              <div><p role="alert" className="text-muted">{error}</p>
                {current && <button type="button" onClick={() => { setError(null); play(); }} className="mt-3 mr-2 rounded-lg border border-line px-4 py-2 hover:bg-fg/10">Resume</button>}
                {onRetry && <button type="button" onClick={onRetry} className="mt-3 rounded-lg border border-line px-4 py-2 hover:bg-fg/10">Try again</button>}</div>
            </div>}
            {canPlay && !playing && !buffering && !activeCp && tab !== "ask" && <div className="absolute top-1/2 left-1/2 z-[5] -translate-x-1/2 -translate-y-1/2">
              <button type="button" aria-label="Play video" onClick={e => { e.stopPropagation(); play(); }}
                className="play-glass grid size-[72px] place-items-center rounded-full text-fg">
                <Icon icon={PlayIcon} size={30} className="translate-x-0.5 fill-current" /></button>
            </div>}
            {activeCp && <CheckpointCard key={activeCp.id} checkpoint={activeCp} index={cpIndex} total={checkpoints.length} provider={provider} thumb={thumbs[activeCp.afterScene]}
              onResult={r => saveResult(activeCp.id, r)} onContinue={continueCp}
              onAskAbout={q => { setActiveCp(null); autoScene.current = null; setTab("ask"); setActiveThread(null); void send(q, null); }} />}
          </div>

        </div>

        {cc && <Captions cues={activeCp ? [] : cues} time={time} />}

      <header data-hidden={!chrome || undefined} {...chromeHover}
        className="chrome scrim-top pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start gap-1 px-2 pt-2 pb-8 sm:px-3">
        <button type="button" aria-label="Back" title="Back" onClick={onBack} className={`${iconBtn} pointer-events-auto`}><Icon icon={ArrowLeft02Icon} /></button>
        <div className="min-w-0 flex-1 pt-0.5 [text-shadow:0_1px_8px_rgba(0,0,0,.6)]">
          <p className="truncate text-xs text-fg/60">{kicker}</p>
          <h1 className="truncate text-base font-semibold tracking-tight sm:text-lg">{title}</h1>
        </div>
        <div className={`pointer-events-auto flex items-center gap-0.5`}>
          {!tab && <>
          {checkpoints.length > 0 && <button type="button" aria-label="Checks" aria-pressed={tab === "checks"} title={`Checks · ${answered} of ${checkpoints.length} answered`} onClick={() => openTab("checks")} className={iconBtn}>
            <Icon icon={CheckListIcon} size={22} />
            <span data-testid="checks-badge" className="absolute -top-0.5 -right-1 rounded-full bg-fg px-1.5 text-[10px] leading-4 font-bold text-bg tabular-nums">{answered}/{checkpoints.length}</span>
          </button>}
          {textbook && <button type="button" aria-label="Textbook" aria-pressed={tab === "textbook"} title="Textbook" onClick={() => openTab("textbook")} className={iconBtn}><Icon icon={BookOpen01Icon} size={22} /></button>}
          <button type="button" aria-label="Transcript" aria-pressed={tab === "transcript"} title="Transcript" onClick={() => openTab("transcript")} className={iconBtn}><Icon icon={TextAlignLeftIcon} size={22} /></button>
          <button type="button" aria-label="Ask" aria-pressed={tab === "ask"} title="Ask a question" onClick={() => openTab("ask")} className={iconBtn}><Icon icon={BubbleChatIcon} size={22} /></button>
          </>}
          <button type="button" aria-label="Toggle fullscreen" title="Fullscreen" onClick={fullscreen} className={iconBtn}><Icon icon={FullScreenIcon} size={22} /></button>
        </div>
      </header>

      <div data-hidden={!chrome || undefined} {...chromeHover} className="chrome scrim-bottom pointer-events-none absolute inset-x-0 bottom-0 z-20 px-2 pt-10 pb-1.5 sm:px-3">
        <div className="group pointer-events-auto relative" onPointerMove={hoverMove} onPointerLeave={() => setHover(null)}>
          {hover && <span role="tooltip" data-testid="scrub-preview" className="pointer-events-none absolute bottom-full left-0 z-10 mb-1 max-w-[20rem] truncate whitespace-nowrap rounded-md bg-black/80 px-2 py-1 text-xs text-fg"
            style={{ transform: `translateX(${hover.x}px) translateX(-50%)` }}>{clock(hover.t)}{(hover.label || generationHint) && ` · ${hover.label || generationHint}`}</span>}
          <div className="pointer-events-none absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-fg/25 transition-transform duration-150 ease-out group-hover:scale-y-150">
            {generating && <div aria-hidden data-testid="seek-generating" className="seek-generating absolute inset-y-0 right-0 overflow-hidden" style={{ width: `${(1 - playable) * 100}%` }} />}
            <div aria-hidden data-testid="seek-playable" className="absolute inset-y-0 left-0 bg-fg/30" style={{ width: `${playable * 100}%` }} />
            <div className="relative h-full w-full origin-left bg-accent" style={{ transform: `scaleX(${p / 100})` }} />
          </div>
          <span aria-hidden className="pointer-events-none absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent opacity-0 transition-opacity duration-150 group-hover:opacity-100" style={{ left: `${p}%` }} />
          <input type="range" aria-label="Seek" aria-valuetext={`${clock(time)} of ${clock(duration)}`} min={0} max={duration || 0} step="any" value={time}
            // Drag = pause once, seek silently, play once on release. play/pause/seek per input event deadlocks WebKit's AVFoundation media stack.
            onPointerDown={() => { scrubResume.current = queue.playing; queue.pause(); }}
            onPointerUp={() => { if (scrubResume.current) { scrubResume.current = false; queue.play(); } }}
            onChange={e => seek(Number(e.target.value))} className="scrubber relative block h-6" style={{ width: `${playable * 100}%` }} />
          {duration > 0 && threads.map(th => <button key={th.id} type="button" aria-label={`Question at ${clock(th.t)}: ${th.title}`} title={th.title}
            onClick={() => { selectThread(th.id); setTab("ask"); }}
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
          <button type="button" aria-label={playing ? "Pause" : "Play"} title={playing ? "Pause" : "Play"} disabled={!canPlay} onClick={toggle} className={iconBtn}>
            <Icon icon={playing ? PauseIcon : PlayIcon} className="fill-current" /></button>
          <button type="button" aria-label="Back 10 seconds" title="Back 10 seconds" disabled={!canPlay} onClick={() => seek(time - 10)} className={iconBtn}><Icon icon={GoBackward10SecIcon} /></button>
          <button type="button" aria-label="Forward 10 seconds" title="Forward 10 seconds" disabled={!canPlay} onClick={() => seek(time + 10)} className={iconBtn}><Icon icon={GoForward10SecIcon} /></button>
          <span title={generationHint || undefined} className="ml-1 whitespace-nowrap">{clock(time)} <span className="text-fg/50">/ {clock(duration)}</span></span>
          <div className="ml-auto flex items-center gap-0.5">
            <Menu label="Playback speed" menuLabel="Speed" trigger={fmtSpeed(speed)} open={speedOpen} onOpenChange={setSpeedOpen} above triggerClassName={`${iconBtn} w-auto min-w-10 px-2 text-[13px] font-semibold`}>
              {SPEEDS.map(r => <button key={r} type="button" role="menuitemradio" tabIndex={-1} aria-checked={r === speed} onClick={() => changeSpeed(r)}>
                {r === 1 ? "Normal" : fmtSpeed(r)}{r === speed && <Icon icon={Tick02Icon} size={16} />}</button>)}
            </Menu>
            <button type="button" aria-label="Captions" aria-pressed={cc} title="Captions" onClick={toggleCc} className={iconBtn}><Icon icon={ClosedCaptionIcon} /></button>
          </div>
        </div>
      </div>
      </div>

      {tab && <SidePanel tab={tab} onTab={next => { if (next === "ask") pause(); setTab(next); }} onClose={() => setTab(null)} time={time} lines={lines} threads={threads} activeThread={activeThread}
        onSelectThread={selectThread} shownMarks={marks?.length ? marked?.at : undefined}
        onShowMarks={at => { if (active) { pause(); seek(active.t); setMarkedReply(at); } }} onSend={send} thinking={thinking} onSeek={seek} onResume={resume}
        checksBadge={<span data-testid="checks-badge" className="absolute -top-0.5 -right-1 rounded-full bg-fg px-1.5 text-[10px] leading-4 font-bold text-bg tabular-nums">{answered}/{checkpoints.length}</span>}
        textbook={followSources?.length
          ? <SourceFollow sources={followSources} scenes={scenes} time={time} />
          : textbook ? ((isOfficeSource(textbook.pdfPath) || isPhotoSource(textbook.pdfPath))
          ? <TextSource passages={passages} scenes={scenes} time={time} transcribed={isPhotoSource(textbook.pdfPath)} />
          : <Textbook source={textbook} scenes={scenes} time={time} />) : undefined}
        checks={checkpoints.length ? <Checks checkpoints={checkpoints} status={status} active={activeCp?.id} onOpen={openCp} isReady={isReady} onQuiz={openQuiz} complete={done} /> : undefined} />}

      {quiz && <Quiz checkpoints={quiz} provider={provider} thumbs={thumbs} onResult={saveResult} onClose={() => setQuiz(null)} onJump={jumpToScene} />}
    </main>
  );
}
