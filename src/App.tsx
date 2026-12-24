import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import useKeybinds from "./hooks/useKeybinds";
import { startMenuBridge, syncMenu } from "./menu";
import Home, { type CourseLessons, type LibraryRoute } from "./home/Home";
import PlayerScreen, { type PlayerProps } from "./player/PlayerScreen";
import VideosPanel from "./player/VideosPanel";
import type { FollowSource } from "./player/SourceFollow";
import { sectionPages, sectionsPassages, sectionsText, type Passage } from "./home/api";
import { stripWatermarks } from "./gen/sanitize";
import { sourceOf, videoJobs, type Job, type VideoJobs } from "./pipeline/jobs";
import { replayStream, tauriVideoStore, type VideoBundle, type VideoStore } from "./storage/videos";
import { isOfficeSource } from "./storage/library";
import { irCache, sourceFor, newId, tauriJsonStore, type JsonStore } from "./storage/store";
import type { PipelineEvent, Progress } from "./pipeline/streamVideo";
import type { LLMProvider } from "./llm/provider";
import { devlog } from "./devlog";
import DevPanel from "./devmode/DevPanel";
import FirstLaunch from "./firstLaunch/FirstLaunch";
import { checksPassed, markChecksPassed } from "./firstLaunch/checks";

type Screen =
  | LibraryRoute
  | { s: "making"; id: string; back?: LibraryRoute; listOpen?: boolean }
  | { s: "watch"; video: VideoBundle; back?: LibraryRoute; listOpen?: boolean };

export default function App({ provider, store = tauriJsonStore, videoStore = tauriVideoStore, initial = { s: "home" } }: { provider?: LLMProvider; store?: JsonStore; videoStore?: VideoStore; initial?: Screen }) {
  const [ready, setReady] = useState(checksPassed);
  const [screen, setScreen] = useState<Screen>(initial);
  const lessons = useRef<CourseLessons>(null);
  // Videos are made by the app: no screen owns them, and closing one stops nothing.
  const [jobs] = useState(() => videoJobs({ store, videoStore, provider }));
  useEffect(() => { void jobs.load().catch(e => devlog(`jobs: not loaded: ${String(e)}`)); }, [jobs]);
  const inLibrary = screen.s !== 'watch' && screen.s !== 'making';
  const libraryRoute = inLibrary ? screen : screen.back ?? { s: 'home' as const };
  useKeybinds({ settings: () => setScreen({ s: 'settings' }) }, !inLibrary);
  useEffect(startMenuBridge, []);
  // PlayerScreen pushes its own (more detailed) state while mounted; this just disables
  // Playback/Panels again once it isn't.
  useEffect(() => { if (inLibrary) syncMenu({ player: false }); }, [inLibrary]);
  const open = (video: VideoBundle, listOpen?: boolean) => setScreen(jobs.snapshot().some(j => j.id === video.id)
    ? { s: 'making', id: video.id, back: libraryRoute, listOpen } : { s: 'watch', video, back: libraryRoute, listOpen });
  /** The player's list of the course's videos; picking one swaps the video and keeps the list open. */
  const videosPanel = (pdfPath: string, current?: string) => {
    const list = lessons.current?.(pdfPath);
    return list && <VideosPanel course={list.course} videos={list.videos} current={current} onOpen={async v => open(await videoStore.load(v.id), true)} />;
  };
  if (!ready) return <FirstLaunch onContinue={() => { try { markChecksPassed(); } catch { /* this session still continues */ } setReady(true); }} />;
  return <>
    <div hidden={!inLibrary}><Home store={videoStore} jsonStore={store} provider={provider} route={libraryRoute} active={inLibrary} onNavigate={setScreen} lessonsRef={lessons}
      jobs={jobs} onOpenVideo={video => open(video)}
      onStart={async (sectionIds, ir, meta, extras = []) => {
        const parts = [{ pdfPath: meta.pdfPath, sectionIds, name: meta.pdfPath.split(/[\\/]/).pop()!, ir }, ...extras].filter(p => p.sectionIds.length);
        const id = await jobs.start({ title: meta.title, detail: meta.detail, parts });
        // Behind another one there is nothing to watch yet: stay here, the sidebar shows it waiting.
        if (jobs.snapshot().find(j => j.id === id)?.state === "making") setScreen(current => 'back' in current ? current : { s: "making", id, back: libraryRoute });
      }} /></div>
    {screen.s === 'watch' && <Player key={screen.video.id} id={screen.video.id} title={screen.video.title} source={screen.video.source} video={screen.video}
      kicker={screen.video.source.sectionTitle !== screen.video.title ? screen.video.source.sectionTitle : "Tangent"}
      videos={videosPanel(screen.video.source.pdfPath, screen.video.id)} listOpen={screen.listOpen} provider={provider} store={store} videoStore={videoStore} onBack={() => setScreen(libraryRoute)} />}
    {screen.s === 'making' && <Making key={screen.id} jobs={jobs} id={screen.id} videosPanel={videosPanel} listOpen={screen.listOpen} provider={provider} store={store} videoStore={videoStore}
      onBack={() => setScreen(libraryRoute)} onStartedAgain={id => setScreen({ ...screen, id })} />}
    <DevPanel />
  </>;
}

type Shared = { listOpen?: boolean; provider?: LLMProvider; store: JsonStore; videoStore: VideoStore; onBack: () => void };

/** A video that is being made, waits or is paused, shown as far as it is. Leaving it changes nothing. */
function Making({ jobs, id, videosPanel, onStartedAgain, ...shared }: Shared & { jobs: VideoJobs; id: string; videosPanel: (pdfPath: string, current?: string) => ReactNode; onStartedAgain: (id: string) => void }) {
  const all = useSyncExternalStore(jobs.subscribe, jobs.snapshot);
  const now = all.find(j => j.id === id), stream = jobs.stream(id);
  // Once it is done it leaves the list; what is on screen plays on.
  const last = useRef<{ job: Job; stream: AsyncIterable<PipelineEvent> }>(undefined);
  if (now && stream) last.current = { job: now, stream };
  const { onBack } = shared, gone = !last.current;
  useEffect(() => { if (gone) onBack(); }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps
  const source = useMemo(() => last.current && sourceOf(last.current.job), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!last.current || !source) return null;
  const { job } = last.current, first = all.find(j => j.state === "making");
  const hold = now?.state === "paused" ? { text: now.reason ?? "Paused.", action: now.lost
    ? { label: "Start again", run: () => { void jobs.startAgain(id).then(next => { if (next) onStartedAgain(next); }, e => devlog(`start again failed: ${String(e)}`)); } }
    : { label: "Continue", run: () => jobs.resume(id) } }
    : now?.state === "waiting" ? { text: first ? `Waiting. “${first.title}” is being made first.` : "Waiting." } : undefined;
  return <Player {...shared} id={id} title={job.title} kicker={job.parts[0].name} source={source} stream={last.current.stream} progress={job.progress} hold={hold}
    videos={videosPanel(source.pdfPath, id)} />;
}

/** The player, with the text and pages its video was made from. */
function Player({ id, title, kicker, source: from, video, stream: live, progress, hold, videos, listOpen, provider, store, videoStore, onBack }: Shared & {
  id: string; title: string; kicker: string; source: VideoBundle["source"]; videos?: ReactNode; progress?: Progress; hold?: PlayerProps["hold"];
  /** Saved, or its events while it is being made. */
  video?: VideoBundle; stream?: AsyncIterable<PipelineEvent>;
}) {
  const stream = useMemo(() => live ?? replayStream(video!), [live, video]);
  const playing = useMemo(() => newId("p"), [stream]); // eslint-disable-line react-hooks/exhaustive-deps -- another stream is another player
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
          if (!ir || !Array.isArray(ir.sections)) { loaded.push({ id: p.id, pdfPath: p.pdfPath, pages: [], passages: [], missing: true }); continue; }
          const ids = p.sectionId.split("+").filter(Boolean);
          const passages = sectionsPassages(ir, ids).map(x => ({ ...x, id: `${p.id}/${x.id}` }));
          loaded.push({ id: p.id, pdfPath: p.pdfPath, pages: isOfficeSource(p.pdfPath) ? [] : sectionPages(ir, p.sectionId), passages });
          const text = stripWatermarks(await sectionsText(ir, ids));
          markdown += (markdown && text ? "\n\n" : "") + text;
        }
        if (live) { setFollowSources(loaded); setPages([]); setSource({ markdown: markdown || title, passages: loaded.flatMap(s => s.passages) }); }
      })();
      return () => { live = false; };
    }
    void irCache(store).get(sourceFor(path).id).then(async ir => {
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
  return <PlayerScreen key={playing} stream={stream} videos={videos} initialTab={listOpen ? "videos" : undefined} title={title} kicker={kicker} progress={progress} hold={hold}
    textbook={{ pdfPath: from.pdfPath, pages }} followSources={followSources} videoId={id} section={source.markdown} passages={source.passages} provider={provider} store={store} videoStore={videoStore} autoPlay trackWatch onBack={onBack} />;
}
