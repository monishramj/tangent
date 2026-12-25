import { plainError } from '../plainError';
import { isPhotoSource } from "../gen/transcribe";
import PhotoConfirm from "./PhotoConfirm";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import useKeybinds from '@/hooks/useKeybinds';
import { open } from '@tauri-apps/plugin-dialog';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import LibraryView, { type LibraryScope, type MoveTarget } from './LibraryView';
import { did, startTour, useTour, type Step } from '@/tour/state';
import { FolderDialog, Sidebar, isSourceDrag, type CourseNode, type FolderAction, type JobAction } from './Shell';
import { JobsShown } from './VideoList';
import { sourceOf, videoJobs, type VideoJobs } from '../pipeline/jobs';
import type { EndNavigation } from '@/player/endedPlayback';
import { courseMap, nextCourseItem } from './course';
import { PdfRelinkContext, pdfRelinkActions, type FindPdf } from './pdfRecovery';
import { editCourse, hiddenSourcePaths, pinnedFirst } from './courseControls';
import { courseDrawing } from './drawings';
import { forgetThumb, prepareThumbs } from '../media/thumbs';
import TitleBar from '@/components/TitleBar';
import Settings from './Settings';
import SourceView from './SourceView';
import { cachedSectionText, multiTitle, pdfScan, sectionsPassages, type IR } from './api';
import { chooseTranscription } from '../library';
import { irCache, tauriJsonStore, type JsonStore } from '../storage/store';
import { addFolder, addSource, courseOf, deleteFolder, scopeOf, removeSource, emptyLibrary, isOfficeSource, isSourceFile, moveSource, readLibrary, recentVideos, saveLibrary, type Library } from '../storage/library';
import { tauriVideoStore, type VideoBundle, type VideoStore } from '../storage/videos';
import { readWatchProgress } from '../storage/watchProgress';
import { selectedProvider } from '../llm/registry';
import type { LLMProvider } from '../llm/provider';
import { sourceQueue, preparationLabel, isPreparing } from './ingestQueue';
import { isDetailLevel, type DetailLevel } from '../gen/script';

export type StartMeta = { pdfPath: string; title: string; detail: DetailLevel };
export type ExtraSource = { pdfPath: string; sectionIds: string[]; ir: IR; name: string };
export type LibraryRoute = { s: 'settings' } | { s: 'home' } | { s: 'folder'; folderId: string } | { s: 'source'; sourceId: string; folderId?: string; seedSelection?: string[] };
/** The course a file belongs to, for the player's heading. */
export type CourseEndNavigation = (videoId: string, source: VideoBundle["source"]) => EndNavigation;
export type CourseName = (pdfPath: string) => { name: string; emoji?: string; color?: string } | undefined;
const isTauri = () => '__TAURI_INTERNALS__' in window;

export default function Home({ onStart = () => {}, onOpenVideo = () => {}, store = tauriVideoStore, jsonStore = tauriJsonStore, provider = selectedProvider, route: controlledRoute, onNavigate, active = true, courseNameRef, courseEndRef, pdfRelinkRef, jobs: owner }: {
  onStart?: (ids: string[], ir: IR, meta: StartMeta, extras?: ExtraSource[]) => void | Promise<void>; onOpenVideo?: (video: VideoBundle, at?: number) => void;
  store?: VideoStore; jsonStore?: JsonStore; provider?: LLMProvider; route?: LibraryRoute; onNavigate?: (route: LibraryRoute) => void; active?: boolean; courseNameRef?: RefObject<CourseName | null>; courseEndRef?: RefObject<CourseEndNavigation | null>; pdfRelinkRef?: RefObject<FindPdf | null>;
  /** The app's one owner of videos being made. */
  jobs?: VideoJobs;
}) {
  const [jobs] = useState(() => owner ?? videoJobs({ store: jsonStore, videoStore: store, provider }));
  const making = useSyncExternalStore(jobs.subscribe, jobs.snapshot);
  const [localRoute, setLocalRoute] = useState<LibraryRoute>({ s: 'home' });
  const route = controlledRoute ?? localRoute;
  const navigate = onNavigate ?? setLocalRoute;
  /** Settings is a page of its own; Back returns to what was open. */
  const beforeSettings = useRef<LibraryRoute>({ s: 'home' });
  if (route.s !== 'settings') beforeSettings.current = route;
  const [library, setLibrary] = useState<Library>(emptyLibrary);
  const libraryRef = useRef(library);
  libraryRef.current = library;
  const [ready, setReady] = useState(false);
  /** The library is on screen; its files may still be loading behind it. */
  const [shown, setShown] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [detail, setDetail] = useState<DetailLevel>('standard');
  const [videos, setVideos] = useState<VideoBundle[]>([]);
  const [error, setError] = useState('');
  const savePreview = useRef<(path: string, preview: { pages: number; thumbnailUrl?: string }) => Promise<void>>(async () => {});
  const [queue] = useState(() => sourceQueue(jsonStore, provider, (path, preview) => savePreview.current(path, preview)));
  const uploads = useSyncExternalStore(queue.subscribe, queue.snapshot);
  const reserved = useRef(new Set<string>());
  const [photoImport, setPhotoImport] = useState<string[] | null>(null);
  const [over, setOver] = useState(false);
  const [fileOver, setFileOver] = useState(false);
  // Photo sources restored at launch without an IR: never re-call the cloud until the user asks.
  const [held, setHeld] = useState<string[]>([]);
  const sourceId = route.s === 'source' ? route.sourceId : undefined;
  const source = library.sources.find(s => s.id === sourceId);
  const job = uploads.find(item => item.path === source?.pdfPath);
  const content = job?.value;
  const loading = !content && source
    ? job?.status === 'reading' && isPhotoSource(source.pdfPath) ? 'Transcribing photo'
      : isPreparing(job) || (!job && !ready) ? 'Loading sections' : ''
    : '';
  const progress = job?.status === 'reading' ? job.progress : undefined;
  // Scanned PDFs (no text layer) get a "Read with Claude" offer until they are transcribed.
  const [scan, setScan] = useState<{ path: string; pages: number } | null>(null);
  const scanPath = source && content && !content.ir.transcribed && !isOfficeSource(source.pdfPath) && !isPhotoSource(source.pdfPath) ? source.pdfPath : undefined;
  useEffect(() => {
    if (!scanPath) return;
    let live = true;
    void pdfScan(scanPath).then(info => { if (live) setScan(info.scanned ? { path: scanPath, pages: info.pages } : null); }).catch(() => {});
    return () => { live = false; };
  }, [scanPath]);
  // A source page sits in the source's own folder (where imports go and Back leads), not where it was opened from.
  const folderId = route.s === 'folder' ? route.folderId : route.s === 'source' ? (source ? source.folderId ?? undefined : route.folderId) : undefined;
  const folder = library.folders.find(f => f.id === folderId);
  // Serialize read/modify/write operations, including background thumbnail updates.
  const writes = useRef<Promise<unknown>>(Promise.resolve());
  const update = (change: (current: Library) => Library) => {
    if (!shown) return Promise.reject(new Error("The library has not loaded. Try opening it again first."));
    const write = writes.current.catch(() => {}).then(async () => {
      const next = change(libraryRef.current);
      await saveLibrary(jsonStore, next);
      libraryRef.current = next; setLibrary(next);
    });
    writes.current = write;
    return write;
  };
  const { findFile } = pdfRelinkActions(update, () => libraryRef.current);
  if (pdfRelinkRef) pdfRelinkRef.current = findFile;
  savePreview.current = (path, preview) => update(current => ({ ...current, sources: current.sources.map(s => s.pdfPath === path ? { ...s, pageCount: preview.pages, thumbnailUrl: preview.thumbnailUrl } : s) }));
  useEffect(() => {
    let live = true;
    void Promise.all([readLibrary(jsonStore), store.list(), jsonStore.read<string>('video-detail')]).then(async ([saved, bundles, preference]) => {
      // Recover PDFs referenced by existing saved videos without relying on old localStorage recents.
      const next = bundles.reduce((all, video) => addSource(all, video.source.pdfPath), saved);
      if (next !== saved) await saveLibrary(jsonStore, next);
      if (live) { libraryRef.current = next; setLibrary(next); setVideos(recentVideos(bundles)); setShown(true); }
      for (const source of next.sources) await queue.restore(source).catch(() => {});
      if (live) { setHeld(next.sources.filter(s => isPhotoSource(s.pdfPath) && !queue.snapshot().some(i => i.path === s.pdfPath)).map(s => s.pdfPath)); }
      if (live) { if (isDetailLevel(preference)) setDetail(preference); setReady(true); }
    }).catch(e => { if (live) setError(`Couldn't open the library. ${plainError(e)}`); });
    return () => { live = false; };
  }, [jsonStore, store, loadAttempt]);
  useEffect(() => {
    if (ready) library.sources.forEach(source => { if (!held.includes(source.pdfPath)) queue.enqueue(source.pdfPath); });
  }, [ready, library.sources, queue, held]);
  const importPaths = async (paths: string[], confirmed = false) => {
    if (!shown) return;
    const fresh = [...new Set(paths)].filter(path => !reserved.current.has(path) && !libraryRef.current.sources.some(s => s.pdfPath === path || s.relinkedPath === path));
    if (!confirmed && fresh.some(isPhotoSource)) { setPhotoImport(fresh); return; }
    const accepted: string[] = [];
    const invalid = paths.some(path => !(isSourceFile(path) || isPhotoSource(path)));
    for (const path of paths) {
      if (!(isSourceFile(path) || isPhotoSource(path)) || reserved.current.has(path) || libraryRef.current.sources.some(s => s.pdfPath === path || s.relinkedPath === path)) continue;
      reserved.current.add(path); accepted.push(path);
    }
    setError(invalid ? "That isn't a PDF, PowerPoint, Word file, or supported photo. Choose .pdf, .pptx, .docx, .jpg, .png, .heic, or .webp." : '');
    if (!accepted.length) return;
    const target = folderId ?? null;
    try {
      await update(current => accepted.reduce((all, path) => addSource(all, path, target && current.folders.some(f => f.id === target) ? target : null), current));
    } catch (e) { setError(`Couldn't add the PDFs. ${plainError(e)}`); }
    finally { accepted.forEach(path => reserved.current.delete(path)); }
  };
  const dropped = useRef(importPaths); dropped.current = active ? importPaths : async () => {};
  useEffect(() => {
    if (!isTauri()) return;
    const unlisten = getCurrentWebview().onDragDropEvent(event => {
      const value = event.payload;
      // Row drags inside the window carry no paths; only files from outside light the overlay.
      setOver(over => value.type === 'enter' ? value.paths.length > 0 : value.type === 'over' ? over : false);
      if (value.type === 'drop' && value.paths.length) void dropped.current(value.paths);
    });
    void unlisten.catch(e => setError(`Couldn't listen for dropped files. ${plainError(e)}`));
    return () => { void unlisten.then(fn => fn(), () => {}); };
  }, []);
  // A video joins the list with its first scene, and changes when it stops, goes on or is done.
  const jobsKey = making.map(j => `${j.id}${j.state}${j.made > 0}`).join();
  useEffect(() => {
    if (active && ready) void store.list().then(bundles => setVideos(recentVideos(bundles))).catch(e => setError(plainError(e)));
  }, [active, ready, store, jobsKey]);
  // Film pictures are drawn while the library is on screen, never beside a playing video.
  useEffect(() => {
    if (!active || !ready || !videos.length) return;
    const stop = new AbortController();
    void prepareThumbs(videos, jsonStore, stop.signal);
    return () => stop.abort();
  }, [active, ready, videos, jsonStore]);
  const home = () => { setError(''); navigate({ s: 'home' }); };
  const hasBook = library.sources.length > 0, hasVideo = videos.length + making.length > 0;
  const { list: firstSteps } = useTour();
  useEffect(() => {
    if (!shown) return;
    startTour(!hasBook && !hasVideo);
    if (hasBook) did('book');
    if (hasVideo) did('video');
  }, [shown, hasBook, hasVideo, firstSteps]);
  /** Each step opens the place where it is done: the last book, the last video. Without one, the step before it. */
  const goToStep = (step: Step) => {
    const book = library.sources[library.sources.length - 1];
    if (step === 'book' || !book) choose();
    else if (step === 'video' || !hasVideo) navigate({ s: 'source', sourceId: book.id });
    else if (making.length) onJob('open', making[0].id);
    else void openVideo(videos[0]);
  };
  const openFolder = (id: string) => {
    setError(''); navigate({ s: 'folder', folderId: id });
    // Home lists the last used courses first.
    void update(current => { const used = courseOf(current, id)?.id; return { ...current, folders: current.folders.map(f => f.id === used ? { ...f, openedAt: Date.now() } : f) }; }).catch(() => {});
  };
  const fileInput = useRef<HTMLInputElement>(null);
  const choose = () => {
    if (!isTauri()) { fileInput.current?.click(); return; }
    void open({ multiple: true, filters: [{ name: 'Documents and photos', extensions: ['pdf', 'pptx', 'docx', 'jpg', 'jpeg', 'png', 'heic', 'webp'] }] }).then(path => { if (path) return importPaths(typeof path === 'string' ? [path] : path); }).catch(e => setError(plainError(e)));
  };
  const [dialog, setDialog] = useState<Exclude<FolderAction, { on: boolean }> | null>(null);
  const onFolderAction = (action: FolderAction) => {
    if (!('on' in action)) { setDialog(action); return; }
    void update(current => editCourse(current, action.folderId, action.kind === 'pin' ? { pinned: action.on } : { hidden: action.on })).catch(e => setError(plainError(e)));
  };
  const course = courseOf(library, folderId);
  /** Up one level: source -> its folder, folder -> its course, course -> Home. */
  const up = () => { setError(''); navigate(route.s === 'settings' ? beforeSettings.current : route.s === 'source' && folder ? { s: 'folder', folderId: folder.id } : route.s === 'folder' && folder?.parentId ? { s: 'folder', folderId: folder.parentId } : { s: 'home' }); };
  useKeybinds({
    home: up,
    settings: () => navigate({ s: 'settings' }),
    newFolder: () => setDialog({ kind: 'create', parentId: course?.id ?? null }),
    choosePdfs: choose,
  }, active);
  const openVideo = async (video: VideoBundle, at?: number) => {
    try { onOpenVideo(making.some(j => j.id === video.id) ? video : await store.load(video.id), at); } catch (e) { setError(`Couldn't open the saved video. ${plainError(e)}`); }
  };
  const removeVideo = async (id: string) => {
    await jobs.discard(id); // still being made: ends first, so nothing is written behind the deletion
    await store.remove(id);
    forgetThumb(id, jsonStore);
    for (const doc of ['threads', 'checks']) void jsonStore.remove(`${doc}-${id}`).catch(() => {});
    setVideos(current => current.filter(v => v.id !== id));
  };
  const onJob = (action: JobAction, id: string) => {
    const job = making.find(j => j.id === id)!;
    if (action === 'open') onOpenVideo({ id, title: job.title, createdAt: job.createdAt, complete: false, scenes: [], source: sourceOf(job) });
    else void (async () => { await jobs[action](id); })().catch(e => setError(plainError(e)));
  };
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true });
  const countIn = (ids: Set<string>) => library.sources.filter(s => s.folderId && ids.has(s.folderId)).length;
  const courses = library.folders.filter(f => !f.parentId).sort((a, b) => pinnedFirst(a, b) || byName(a, b)).map(c => ({
    ...c,
    folders: library.folders.filter(f => f.parentId === c.id).sort(byName).map(f => ({ id: f.id, name: f.name, count: countIn(new Set([f.id])) })),
  })) satisfies CourseNode[];
  const shownCourses = courses.filter(c => !c.hidden);
  const hiddenPaths = useMemo(() => hiddenSourcePaths(library), [library]);
  const moveTargets: MoveTarget[] = [{ id: null, name: 'Home (no course)' }, ...shownCourses.flatMap(c => [{ id: c.id, name: c.name }, ...c.folders.map(f => ({ id: f.id, name: f.name, indent: true }))])];
  const videoCounts = videos.reduce((m, v) => m.set(v.source.pdfPath, (m.get(v.source.pdfPath) ?? 0) + 1), new Map<string, number>());
  const known = new Set(library.folders.map(f => f.id));
  const contentOf = (sourceId: string) => uploads.find(u => u.path === library.sources.find(s => s.id === sourceId)?.pdfPath)?.value;
  /** One video from sections of one or more sources, played in pick order; the first source owns the video. */
  const startPicks = (picks: { sourceId: string; sectionIds: string[] }[], detail: DetailLevel) => {
    const parts = picks.flatMap(p => {
      const src = library.sources.find(s => s.id === p.sourceId), value = contentOf(p.sourceId);
      return src && value && p.sectionIds.length ? [{ pdfPath: src.pdfPath, sectionIds: p.sectionIds, ir: value.ir, name: src.name, sections: value.sections }] : [];
    });
    if (!parts.length) return;
    const titles = parts.flatMap(p => p.sectionIds.map(id => p.sections.find(s => s.id === id)?.title ?? id));
    const [first, ...rest] = parts.map(({ sections: _, ...p }) => p);
    const meta = { pdfPath: first.pdfPath, title: multiTitle(titles), detail };
    return rest.length ? onStart(first.sectionIds, first.ir, meta, rest) : onStart(first.sectionIds, first.ir, meta);
  };
  const setDetailSaved = (value: DetailLevel) => { setDetail(value); void jsonStore.write('video-detail', value).catch(e => setError(plainError(e))); };
  // Sections are stable once read, so the course map is only rebuilt when a file or a video changes.
  const studyKey = library.sources.map(s => `${s.id}${s.folderId}${s.name}${s.thumbnailUrl?.length}${contentOf(s.id)?.sections.map(x => x.title).join()}`).join();
  const allStudy = useMemo(() => library.sources.map(s => ({ ...s, sections: contentOf(s.id)?.sections })), [studyKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const scopeIds = folder ? scopeOf(library, folder.id) : null;
  const inScope = (s: { folderId?: string | null }) => scopeIds ? !!s.folderId && scopeIds.has(s.folderId) : !s.folderId || !known.has(s.folderId);
  const pendingSources = library.sources.filter(s => {
    if (!folder && hiddenPaths.has(s.pdfPath)) return false;
    const item = uploads.find(u => u.path === s.pdfPath);
    return item ? isPreparing(item) || item.status === 'failed' : !held.includes(s.pdfPath); // a new file is queued a moment after it is added
  });
  const appearances = new Map(library.sources.map(s => [s.pdfPath, { course: courses.find(c => c.id === courseOf(library, s.folderId)?.id) }]));
  /** Last opened, last watched or last given a video. */
  const recentCourses = () => {
    const used = new Map(library.folders.map(f => [f.id, f.openedAt ?? 0]));
    for (const v of videos) {
      const id = appearances.get(v.source.pdfPath)?.course?.id;
      if (id) used.set(id, Math.max(used.get(id) ?? 0, v.createdAt, readWatchProgress(v.id)?.updatedAt ?? 0));
    }
    return shownCourses.map(c => ({ ...c, count: countIn(scopeOf(library, c.id)) })).sort((x, y) => pinnedFirst(x, y) || used.get(y.id)! - used.get(x.id)!);
  };
  const inFolder = useMemo(() => folder ? allStudy.filter(inScope) : allStudy, [allStudy, folder?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const folderVideos = useMemo(() => recentVideos(videos, folder ? new Set(inFolder.map(s => s.pdfPath)) : undefined), [videos, inFolder]); // eslint-disable-line react-hooks/exhaustive-deps
  if (courseNameRef) courseNameRef.current = pdfPath => courseOf(library, library.sources.find(s => s.pdfPath === pdfPath)?.folderId);
  if (courseEndRef) courseEndRef.current = (videoId, source) => {
    const owner = courseOf(library, library.sources.find(s => s.pdfPath === source.pdfPath)?.folderId);
    if (!owner) return { backToCourse: home };
    const folders = scopeOf(library, owner.id);
    const sources = allStudy.filter(s => s.folderId && folders.has(s.folderId));
    const courseVideos = recentVideos(videos, new Set(sources.map(s => s.pdfPath)));
    const target = nextCourseItem({ id: videoId, source }, courseMap(sources, courseVideos), courseVideos);
    return {
      backToCourse: () => openFolder(owner.id),
      next: target && { kind: target.kind, title: target.title, open: () => target.kind === 'video'
        ? openVideo(target.video)
        : navigate({ s: 'source', sourceId: target.source.id, seedSelection: [target.section.id] }) },
    };
  };
  const reading = uploads.find(item => item.status === 'reading') ?? uploads.find(isPreparing);
  const readingSource = reading && library.sources.find(s => s.pdfPath === reading.path);
  const scope: LibraryScope = !folder ? { kind: 'home' } : folder.parentId && course
    ? { kind: 'folder', id: folder.id, name: folder.name, course: { id: course.id, name: course.name, emoji: course.emoji, color: course.color } }
    : { kind: 'course', id: folder.id, name: folder.name, emoji: folder.emoji, color: folder.color, pinned: folder.pinned, hidden: folder.hidden };
  const dialogFolder = dialog && dialog.kind !== 'create' ? library.folders.find(f => f.id === dialog.folderId) : undefined;
  const deleteSource = async (id: string) => {
    const gone = library.sources.find(s => s.id === id);
    if (!gone) return;
    // Videos belong to their PDF; leaving them would also bring the source back on the next launch (bundle recovery).
    queue.remove(gone.pdfPath);
    const owned = new Set([...making.filter(j => j.parts[0].pdfPath === gone.pdfPath), ...(await store.list()).filter(v => v.source.pdfPath === gone.pdfPath)].map(v => v.id));
    for (const id of owned) await removeVideo(id);
    await update(current => removeSource(current, id));
    await irCache(jsonStore).remove(id).catch(() => {});
  };
  const moveTo = (id: string, target: string | null) => update(current => moveSource(current, id, target)).catch(e => setError(plainError(e)));
  const sourceVideos = useMemo(() => recentVideos(videos, new Set([source?.pdfPath ?? ''])), [videos, source?.pdfPath]);
  const page = route.s === 'settings' ? <Settings onBack={up} />
    : route.s === 'source' && source ? <SourceView key={source.id} source={source} seedSelection={route.seedSelection} drawing={courseDrawing(course?.name ?? '', course?.emoji)}
      crumbs={[...(!folder ? [{ label: 'Home', onClick: home }] : []), ...(course ? [{ label: course.name, onClick: () => openFolder(course.id) }] : []), ...(folder && folder.parentId ? [{ label: folder.name, onClick: () => openFolder(folder.id) }] : [])]}
      sections={content?.sections ?? []} videos={sourceVideos}
      initialDetail={detail} onDetailChange={setDetailSaved}
      sectionMarkdown={id => content ? cachedSectionText(content.ir, id) : ""}
      scan={scan && scan.path === scanPath ? { pages: scan.pages, onRead: () => { const path = scan.path; setScan(null); void chooseTranscription(path, jsonStore).then(() => { queue.enqueue(path, 'force'); }).catch(e => setError(plainError(e))); } } : undefined}
      loading={loading} progress={progress} error={error || (job?.failure?.reason ?? '')} cleanupPending={job?.status === 'tidying'} warning={job?.warning} onRetryCleanup={job?.status === 'failed' || job?.warning ? () => { queue.retry(source.pdfPath); } : undefined} preparation={job}
      onOpenVideo={v => void openVideo(v)} onDeleteVideo={removeVideo}
      passages={content && (isOfficeSource(source.pdfPath) || isPhotoSource(source.pdfPath)) ? sectionsPassages(content.ir, content.sections.map(s => s.id)) : undefined}
      onGenerate={(ids, detail) => { void (async () => { await startPicks([{ sourceId: source.id, sectionIds: ids }], detail); })().catch(e => setError(`Couldn't make the video. ${plainError(e)}`)); }} />
    : <LibraryView key={folder?.id ?? 'home'} scope={scope}
      folders={scope.kind === 'course' ? courses.find(c => c.id === scope.id)?.folders : scope.kind === 'home' ? recentCourses() : undefined}
      appearances={appearances} pendingSources={pendingSources} sectionsLoading={!!folder && !ready} studySources={folder ? inFolder : inFolder.filter(s => !hiddenPaths.has(s.pdfPath))}
      sources={library.sources.filter(s => folder ? s.folderId === folder.id : inScope(s))}
      onChooseSections={(id, sectionId) => { setError(''); navigate({ s: 'source', sourceId: id, folderId: folder?.id, seedSelection: sectionId ? [sectionId] : [] }); }}
      videos={folder ? folderVideos : folderVideos.filter(v => !hiddenPaths.has(v.source.pdfPath))} videoCounts={videoCounts} moveTargets={moveTargets}
      onOpenFolder={openFolder} onOpenSource={id => { setError(''); navigate({ s: 'source', sourceId: id, folderId: folder?.id }); }}
      onOpenVideo={(v, at) => void openVideo(v, at)}
      passageIds={(id, ids) => { const ir = contentOf(id)?.ir; return ir ? sectionsPassages(ir, ids).map(p => p.id) : []; }} onDeleteVideo={removeVideo}
      onAddFiles={choose} onFolderAction={onFolderAction} active={active}
      make={folder ? { detail, onDetailChange: setDetailSaved, onGenerate: startPicks,
        sectionMarkdown: (sourceId, id) => { const ir = contentOf(sourceId)?.ir; return ir ? cachedSectionText(ir, id) : ""; } } : undefined}
      uploads={uploads} onRetryUpload={path => { queue.retry(path); }}
      heldPhotos={held} onTranscribe={path => { setHeld(h => h.filter(p => p !== path)); queue.enqueue(path, true); }}
      onMoveSource={(id, target) => update(current => moveSource(current, id, target))} onDeleteSource={deleteSource}
      loading={!shown && !error ? 'Opening your library' : ''} error={error} onRetry={error ? () => { setError(''); if (!ready) setLoadAttempt(n => n + 1); } : undefined} />;
  // Pages slide a little the way you went: deeper from the right, back from the left.
  const depth = route.s === 'home' ? 0 : route.s === 'folder' ? folder?.parentId ? 2 : 1 : route.s === 'source' ? 3 : 4;
  const at = active ? JSON.stringify([route.s, folder?.id, sourceId]) : 'player';
  const moved = useRef({ at, depth, dir: undefined as 'in' | 'back' | undefined });
  if (moved.current.at !== at) moved.current = { at, depth: active ? depth : 9, dir: moved.current.at === 'player' ? undefined : depth < moved.current.depth ? 'back' : 'in' }; // a video has its own way out
  const dropFiles = route.s !== 'settings';
  return <PdfRelinkContext.Provider value={findFile}><JobsShown value={making}><div className="tl-app" data-alone={route.s === 'settings' || undefined}>
    {photoImport && <PhotoConfirm count={photoImport.filter(isPhotoSource).length} onCancel={() => setPhotoImport(null)} onConfirm={() => { const paths = photoImport; setPhotoImport(null); void importPaths(paths, true); }} />}
    {dialog && (dialog.kind === 'create' || dialogFolder) && <FolderDialog key={JSON.stringify(dialog)} action={dialog} folder={dialogFolder} isCourse={dialog.kind === 'create' ? !dialog.parentId : !dialogFolder?.parentId} onClose={() => setDialog(null)}
      colors={courses.map(c => c.color)} onCreate={async (name, emoji, color) => {
        let id = '';
        await update(current => { const next = addFolder(current, name, emoji, dialog.kind === 'create' ? dialog.parentId : null, color); id = next.folders[next.folders.length - 1].id; return next; });
        openFolder(id);
      }}
      onEdit={edit => update(current => dialog.kind === 'edit' ? editCourse(current, dialog.folderId, edit) : { ...current, folders: current.folders.map(f => f.id === dialogFolder?.id ? { ...f, name: edit.name } : f) })}
      onDelete={async () => {
        const gone = dialogFolder!;
        await update(current => deleteFolder(current, gone.id));
        if (folder && (folder.id === gone.id || folder.parentId === gone.id)) { if (gone.parentId) openFolder(gone.parentId); else home(); }
      }} />}
    {route.s !== 'settings' && <Sidebar courses={courses} loading={!shown && !error} active={folder ? folder.id : 'home'}
      reading={reading && readingSource && !hiddenPaths.has(readingSource.pdfPath) ? { name: readingSource.name, label: reading.progress?.label ?? preparationLabel(reading), onOpen: () => navigate({ s: 'source', sourceId: readingSource.id }) } : undefined} jobs={making.filter(j => !hiddenPaths.has(j.parts[0].pdfPath))} onJob={onJob}
      onHome={home} onOpenFolder={openFolder} onSettings={() => navigate({ s: 'settings' })} onFolderAction={onFolderAction} onDropSource={moveTo} onStep={goToStep} />}
    <TitleBar />
    <main className="tl-main" data-dir={moved.current.dir} data-testid={dropFiles ? 'dropzone' : undefined}
      onDragOver={dropFiles ? e => { if (isSourceDrag(e)) return; e.preventDefault(); setFileOver(true); } : undefined}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setFileOver(false); }}
      onDrop={dropFiles ? e => { e.preventDefault(); setFileOver(false); if (isSourceDrag(e) || !shown) return; const files = Array.from(e.dataTransfer?.files ?? []); if (files.length) void importPaths(files.map(file => (file as File & { path?: string }).path ?? file.name)); } : undefined}>
      {page}
      {dropFiles && (over || fileOver) && <div className="tl-drop-overlay" aria-hidden><span>Drop to add to {folder?.name ?? 'Home'}</span></div>}
    </main>
    <input ref={fileInput} type="file" multiple accept=".jpg,.jpeg,.png,.heic,.webp,application/pdf,.pdf,.pptx,.docx,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden
      onChange={e => { void importPaths(Array.from(e.target.files ?? []).map(file => (file as File & { path?: string }).path ?? file.name)); e.target.value = ''; }} />
  </div></JobsShown></PdfRelinkContext.Provider>;
}
