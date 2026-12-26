import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type SetStateAction } from "react";
import { flushSync } from "react-dom";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { PdfRelinkContext, type FindPdf } from "./home/pdfRecovery";
import { stepPreference, uiZoom, useStepPreference } from "./displayPreferences";
import { useWindowFrame } from "./components/TitleBar";
import useKeybinds from "./hooks/useKeybinds";
import { startMenuBridge, syncMenu } from "./menu";
import Home, { type CourseName, type CourseEndNavigation, type LibraryRoute } from "./home/Home";
import Loading from "./player/Loading";
import PlayerScreen, { type PlayerProps } from "./player/PlayerScreen";
import type { FollowSource } from "./player/SourceFollow";
import { cachedSectionText, sectionPages, sectionsPassages, sectionsText, type Passage } from "./home/api";
import { stripWatermarks } from "./gen/sanitize";
import { sourceOf, videoJobs, type Job, type VideoJobs } from "./pipeline/jobs";
import { replayStream, tauriVideoStore, type VideoBundle, type VideoStore } from "./storage/videos";
import { isOfficeSource } from "./storage/library";
import { isPhotoSource } from "./gen/transcribe";
import { irCache, sourceFor, newId, tauriJsonStore, type JsonStore } from "./storage/store";
import type { PipelineEvent, Progress } from "./pipeline/streamVideo";
import type { LLMProvider } from "./llm/provider";
import { devlog } from "./devlog";
import DevPanel from "./devmode/DevPanel";
import { ReportHost } from "./components/ReportProblem";
import FirstLaunch from "./firstLaunch/FirstLaunch";
import { checksPassed, markChecksPassed } from "./firstLaunch/checks";

type Screen =
  | LibraryRoute
  | { s: "making"; id: string; back?: LibraryRoute }
  | { s: "watch"; video: VideoBundle; /** Seconds: open at one of its parts. */ at?: number; back?: LibraryRoute };

const inPlayer = (screen: Screen) => screen.s === "watch" || screen.s === "making";

export default function App({ provider, store = tauriJsonStore, videoStore = tauriVideoStore, initial = { s: "home" } }: { provider?: LLMProvider; store?: JsonStore; videoStore?: VideoStore; initial?: Screen }) {
  const [ready, setReady] = useState(checksPassed);
  const [screen, show] = useState<Screen>(initial);
  const at = useRef(screen);
  /** Into and out of a video the lights go down and up (::view-transition in index.css); an engine without that just switches. */
  const setScreen = useCallback((next: SetStateAction<Screen>) => {
    const from = at.current;
    at.current = typeof next === "function" ? next(from) : next;
    if (inPlayer(from) === inPlayer(at.current) || !document.startViewTransition) return show(at.current);
    // The engine calls this a moment later: show what is wanted by then. It rejects when it skips the animation (hidden window), after switching anyway.
    document.startViewTransition(() => flushSync(() => show(at.current))).ready.catch(() => {});
  }, []);
  const courseName = useRef<CourseName>(null);
  const pdfRelink = useRef<FindPdf>(null);
  const findPdf: FindPdf = (path, retry) => pdfRelink.current?.(path, retry) ??
    Promise.resolve({ kind: 'error', reason: 'The library is still opening.' });
  const courseEnd = useRef<CourseEndNavigation>(null);
  const endNavigation: CourseEndNavigation = (id, source) => courseEnd.current?.(id, source) ?? {};
  const course: CourseName = pdfPath => courseName.current?.(pdfPath);
  // Videos are made by the app: no screen owns them, and closing one stops nothing.
  const [jobs] = useState(() => videoJobs({ store, videoStore, provider }));
  useEffect(() => { void jobs.load().catch(e => devlog(`jobs: not loaded: ${String(e)}`)); }, [jobs]);
  const inLibrary = !inPlayer(screen);
  const libraryRoute = inLibrary ? screen : screen.back ?? { s: 'home' as const };
  const zoom = useStepPreference(uiZoom);
  useWindowFrame(zoom);
  useEffect(() => {
    if ("__TAURI_INTERNALS__" in window) {
      void getCurrentWebview().setZoom(zoom / 100).catch(e => devlog(`zoom: ${String(e)}`));
    }
  }, [zoom]);
  const changeZoom = (direction: -1 | 0 | 1) => {
    try { stepPreference(uiZoom, direction); }
    catch (e) { devlog(`zoom preference: ${String(e)}`); }
  };
  useKeybinds({ zoomIn: () => changeZoom(1), zoomOut: () => changeZoom(-1), zoomReset: () => changeZoom(0) });
  useKeybinds({ settings: () => setScreen({ s: 'settings' }) }, !inLibrary);
  useEffect(startMenuBridge, []);
  // PlayerScreen pushes its own (more detailed) state while mounted; this just disables
  // Playback/Panels again once it isn't.
  useEffect(() => { if (inLibrary) syncMenu({ player: false }); }, [inLibrary]);
  const open = (video: VideoBundle, at?: number) => setScreen(jobs.snapshot().some(j => j.id === video.id)
    ? { s: 'making', id: video.id, back: libraryRoute } : { s: 'watch', video, at, back: libraryRoute });
  if (!ready) return <><FirstLaunch onContinue={() => { try { markChecksPassed(); } catch { /* this session still continues */ } setReady(true); }} onLater={() => setReady(true)} /><ReportHost /></>;
  return <PdfRelinkContext.Provider value={findPdf}>
    <div hidden={!inLibrary}><Home store={videoStore} jsonStore={store} provider={provider} route={libraryRoute} active={inLibrary} onNavigate={setScreen} courseNameRef={courseName} courseEndRef={courseEnd} pdfRelinkRef={pdfRelink}
      jobs={jobs} onOpenVideo={open}
      onStart={async (sectionIds, ir, meta, extras = []) => {
        const parts = [{ pdfPath: meta.pdfPath, sectionIds, name: meta.pdfPath.split(/[\\/]/).pop()!, ir }, ...extras].filter(p => p.sectionIds.length);
        const id = await jobs.start({ title: meta.title, detail: meta.detail, parts });
        // Behind another one there is nothing to watch yet: stay here, the sidebar shows it waiting.
        if (jobs.snapshot().find(j => j.id === id)?.state === "making") setScreen(current => 'back' in current ? current : { s: "making", id, back: libraryRoute });
      }} /></div>
    {screen.s === 'watch' && <Player key={screen.video.id} id={screen.video.id} title={screen.video.title} source={screen.video.source} video={screen.video} startAt={screen.at}
      course={course(screen.video.source.pdfPath)} provider={provider} store={store} videoStore={videoStore} endNavigation={endNavigation} onBack={() => setScreen(libraryRoute)} />}
    {screen.s === 'making' && <Making key={screen.id} jobs={jobs} id={screen.id} course={course} provider={provider} store={store} videoStore={videoStore} endNavigation={endNavigation}
      onBack={() => setScreen(libraryRoute)} onStartedAgain={id => setScreen({ ...screen, id })} />}
    <DevPanel />
    <ReportHost />
  </PdfRelinkContext.Provider>;
}

type Shared = { provider?: LLMProvider; store: JsonStore; videoStore: VideoStore; endNavigation: CourseEndNavigation; onBack: () => void };

/** A video that is being made, waits or is paused, shown as far as it is. Leaving it changes nothing. */
function Making({ jobs, id, course, onStartedAgain, ...shared }: Shared & { jobs: VideoJobs; id: string; course: CourseName; onStartedAgain: (id: string) => void }) {
  const all = useSyncExternalStore(jobs.subscribe, jobs.snapshot);
  const now = all.find(j => j.id === id), stream = jobs.stream(id);
  // Once it is done it leaves the list; what is on screen plays on.
  const last = useRef<{ job: Job; stream: AsyncIterable<PipelineEvent> }>(undefined);
  if (now && stream) last.current = { job: now, stream };
  const { onBack } = shared, gone = !last.current;
  useEffect(() => { if (gone) onBack(); }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps
  const source = useMemo(() => last.current && sourceOf(last.current.job), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!last.current || !source) return <main className="relative h-screen bg-bg"><Loading message="Opening video" /></main>;
  const { job } = last.current, first = all.find(j => j.state === "making");
  const hold = now?.state === "paused" ? { text: now.reason ?? "Paused.", action: now.lost
    ? { label: "Start again", run: () => { void jobs.startAgain(id).then(next => { if (next) onStartedAgain(next); }, e => devlog(`start again failed: ${String(e)}`)); } }
    : { label: "Continue", run: () => jobs.resume(id) } }
    : now?.state === "waiting" ? { text: first ? `Waiting. “${first.title}” is being made first.` : "Waiting." } : undefined;
  return <Player {...shared} id={id} title={job.title} course={course(job.parts[0].pdfPath)} source={source} stream={last.current.stream} progress={job.progress} hold={hold} />;
}

/** The player, with the text and pages its video was made from. */
function Player({ id, title, course, source: from, video, startAt, stream: live, progress, hold, provider, store, videoStore, onBack, endNavigation }: Shared & {
  id: string; title: string; course: PlayerProps["course"]; source: VideoBundle["source"]; progress?: Progress; hold?: PlayerProps["hold"];
  /** Saved, or its events while it is being made. */
  video?: VideoBundle; startAt?: number; stream?: AsyncIterable<PipelineEvent>;
}) {
  const stream = useMemo(() => live ?? replayStream(video!), [live, video]);
  const playing = useMemo(() => newId("p"), [stream]); // eslint-disable-line react-hooks/exhaustive-deps -- another stream is another player
  const [sourceLoading, setSourceLoading] = useState(true);
  const [pages, setPages] = useState<number[]>([]);
  const [followSources, setFollowSources] = useState<FollowSource[] | undefined>();
  const [source, setSource] = useState<{ markdown: string; passages: Passage[] }>({ markdown: title, passages: [] });
  const readingFormulas = progress?.step === "formulas"; // the text is better once they are in it
  useEffect(() => {
    let live = true;
    const path = from.pdfPath;
    const parts = from.also?.length
      ? [{ id: from.id ?? sourceFor(path).id, pdfPath: path, sectionId: from.sectionId }, ...from.also]
      : null;
    if (parts) {
      void (async () => {
        const loaded: FollowSource[] = [];
        let markdown = "";
        for (const p of parts) {
          const ir = await irCache(store).get(p.id).catch(() => null);
          if (!ir || !Array.isArray(ir.sections)) {
            loaded.push({ id: p.id, pdfPath: p.pdfPath, pages: [], passages: [], missing: isOfficeSource(p.pdfPath) || isPhotoSource(p.pdfPath) });
            continue;
          }
          const ids = p.sectionId.split("+").filter(Boolean);
          const passages = sectionsPassages(ir, ids).map(x => ({ ...x, id: `${p.id}/${x.id}` }));
          loaded.push({ id: p.id, pdfPath: p.pdfPath, pages: isOfficeSource(p.pdfPath) ? [] : sectionPages(ir, p.sectionId), passages });
          const text = stripWatermarks(await sectionsText(ir, ids).catch(() => ids.map(id => cachedSectionText(ir, id)).join("\n\n")));
          markdown += (markdown && text ? "\n\n" : "") + text;
        }
        if (live) { setSourceLoading(false); setFollowSources(loaded); setPages([]); setSource({ markdown: markdown || title, passages: loaded.flatMap(s => s.passages) }); }
      })();
      return () => { live = false; };
    }
    void irCache(store).get(sourceFor(path).id).catch(() => null).then(async ir => {
      if (live) setSourceLoading(false);
      if (!ir || !Array.isArray(ir.sections)) return;
      const ids = from.sectionId.split("+");
      const passages = sectionsPassages(ir, ids);
      if (live) {
        setPages(isOfficeSource(path) ? [] : sectionPages(ir, from.sectionId));
        setSource({ markdown: passages.map(p => p.markdown).join("\n\n") || title, passages });
      }
      const markdown = stripWatermarks(await sectionsText(ir, ids));
      if (live && markdown) setSource({ markdown, passages });
    }).catch(() => {});
    return () => { live = false; };
  }, [from, title, store, readingFormulas]);
  return <PlayerScreen key={playing} stream={stream} title={title} course={course} progress={progress} hold={hold}
    textbook={{ pdfPath: from.pdfPath, pages }} followSources={followSources} sourceLoading={sourceLoading} videoId={id} section={source.markdown} passages={source.passages} provider={provider} store={store} videoStore={videoStore} autoPlay trackWatch startAt={startAt} onBack={onBack} getEndNavigation={() => endNavigation(id, from)} />;
}
