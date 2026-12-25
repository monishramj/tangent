import { plainError } from '../plainError';
import { isPhotoSource } from "../gen/transcribe";
import { useEffect, useMemo, useState } from 'react';
import Icon from '@/components/Icon';
import { colorStyle } from '../storage/courseColors';
import ChalkPlaceholder from "@/components/ChalkPlaceholder";
import LoadingCircle from "@/components/LoadingCircle";
import { arrowFocus, useContextMenu, type MenuItem } from '@/components/ui/ContextMenu';
import { narrationLines, nowSayingAt } from '@/tutor/narration';
import { isOfficeSource } from '../storage/library';
import type { VideoBundle } from '../storage/videos';
import { readWatchProgress, type WatchProgress } from '../storage/watchProgress';
import { courseMap, coursePlaylist, resumeLesson, matchesSearch, searchQuery, type CourseGroup, type StudySource } from './course';
import { CourseDrawing, courseDrawing } from './drawings';
import VideoList, { durationLabel, minutesLeft, VideoThumb, type Appearances } from './VideoList';
import { readCoursePage } from './coursePage';
import { isPreparing, preparationLabel, type IngestItem } from './ingestQueue';
import useKeybinds from '@/hooks/useKeybinds';
import CourseSearch from './CourseSearch';
import { courseMenu, PageHead, SOURCE_DRAG, useSourceDrop, type FolderAction } from './Shell';
import Trail, { type MakeVideo } from './CourseTrail';
import { buildTrail, countStops, splitTitle } from './chapters';
import book from './chalk/book.png';
import './views.css';

export type SourceSummary = {
  id: string; name: string; pdfPath: string; folderId?: string | null;
  thumbnailUrl?: string; pageCount?: number;
};
/** Home, a course, or a folder inside a course. */
export type LibraryScope = { kind: 'home' } | { kind: 'course'; id: string; name: string; emoji?: string; color?: string; pinned?: boolean; hidden?: boolean } | { kind: 'folder'; id: string; name: string; course: { id: string; name: string; emoji?: string; color?: string } };
export type MoveTarget = { id: string | null; name: string; indent?: boolean };
type Mutation = void | Promise<void>;
export type LibraryViewProps = {
  scope: LibraryScope;
  /** The folders of a course; on Home, the courses, last used first. */
  folders?: { id: string; name: string; count: number; emoji?: string; color?: string; pinned?: boolean; hidden?: boolean }[];
  /** On screen; the player covers it otherwise. */
  active?: boolean;
  appearances?: Appearances;
  /** Everything here with its sections once read: the course's files, or the whole library on Home (for search). */
  studySources?: StudySource[];
  pendingSources?: SourceSummary[]; sectionsLoading?: boolean;
  /** Files directly here: outside any course on Home, outside folders in a course. */
  sources: SourceSummary[]; videos: VideoBundle[];
  videoCounts?: Map<string, number>; moveTargets?: MoveTarget[];
  onOpenFolder: (id: string) => void; onOpenSource: (id: string) => void; onOpenVideo: (video: VideoBundle, at?: number) => void;
  /** Ids of the paragraphs in some sections of a file. */
  passageIds?: (sourceId: string, sectionIds: string[]) => string[];
  onChooseSections?: (id: string, sectionId?: string) => void;
  onAddFiles: () => void; onFolderAction: (action: FolderAction) => void;
  uploads?: IngestItem<unknown>[]; onRetryUpload?: (path: string) => void;
  heldPhotos?: string[]; onTranscribe?: (path: string) => void;
  onMoveSource: (id: string, folderId: string | null) => Mutation;
  /** Removes a source and the videos made from it (the file on disk stays). */
  onDeleteSource?: (id: string) => Mutation;
  onDeleteVideo?: (id: string) => Mutation;
  /** Course or folder: tick sections, make one video of them. */
  make?: MakeVideo;
  loading?: string; error?: string; onRetry?: () => void;
};

export const kindLabel = (s: SourceSummary) => /\.pptx$/i.test(s.pdfPath) ? 'Slides' : isOfficeSource(s.pdfPath) ? 'Document' : isPhotoSource(s.pdfPath) ? 'Photo' : `PDF${s.pageCount ? `, ${s.pageCount} pages` : ''}`;
export function Cover({ source, label }: { source: SourceSummary; label?: string }) {
  const [loaded, setLoaded] = useState<string>();
  const [failed, setFailed] = useState<string>();
  const url = source.thumbnailUrl;
  const waiting = url && failed !== url && loaded !== url;
  return <span className="tl-cover-page" data-loading={!!waiting || undefined}>
    {waiting && <ChalkPlaceholder label={label} shape="frame" className="chalk-placeholder-cover" />}
    {url && failed !== url ? <img src={url} alt="" draggable={false} className={waiting ? 'opacity-0' : 'fade-in'}
      onLoad={() => setLoaded(url)} onError={() => setFailed(url)} /> : <Icon icon="file" size={20} />}
  </span>;
}

export default function LibraryView(props: LibraryViewProps) {
  const { scope, sources, videos, folders = [] } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [view, setView] = useState<'main' | 'map' | 'sources'>('main');
  const [finding, setFinding] = useState(false);
  useKeybinds({ search: () => { if (scope.kind === 'home') document.querySelector<HTMLElement>('.tl-tools input')?.focus(); else setFinding(true); } }, props.active !== false);
  const { show, menu } = useContextMenu();
  const drop = useSourceDrop((id, target) => mutate(() => props.onMoveSource(id, target)));
  const scopeId = scope.kind === 'home' ? 'home' : scope.id;
  useEffect(() => { setError(''); setConfirmDelete(null); setView('main'); }, [scopeId]);
  const mutate = async (action: () => Mutation) => {
    setBusy(true); setError('');
    try { await action(); } catch (e) { setError(plainError(e)); }
    finally { setBusy(false); }
  };
  const sourceMenu = (s: SourceSummary): MenuItem[] => [
    { label: 'Open', onSelect: () => props.onOpenSource(s.id) },
    { heading: 'Move to' },
    ...(props.moveTargets ?? []).map(t => ({ label: t.name, indent: t.indent, checked: (s.folderId ?? null) === t.id, disabled: busy,
      onSelect: () => { if ((s.folderId ?? null) !== t.id) void mutate(() => props.onMoveSource(s.id, t.id)); } })),
    ...(props.onDeleteSource ? ['separator' as const, { label: 'Delete…', danger: true, onSelect: () => setConfirmDelete(s.id) }] : []),
  ];
  const folderMenu = (f: { id: string }, open = true): MenuItem[] => [
    ...(open ? [{ label: 'Open', onSelect: () => props.onOpenFolder(f.id) }] : []),
    { label: 'Rename folder', onSelect: () => props.onFolderAction({ kind: 'rename', folderId: f.id }) }, 'separator',
    { label: 'Delete folder…', danger: true, onSelect: () => props.onFolderAction({ kind: 'delete', folderId: f.id }) },
  ];
  const scopeMenu = (): MenuItem[] => scope.kind === 'home' ? [] : scope.kind === 'folder' ? folderMenu(scope, false) : courseMenu(scope, props.onFolderAction);
  const fileRows = (files: SourceSummary[], label = 'Reading material') => <ul className="tl-rows" aria-label={label} onKeyDown={e => arrowFocus(e, '.tl-file-open')}>
    {files.map(s => { const upload = props.uploads?.find(item => item.path === s.pdfPath), count = props.videoCounts?.get(s.pdfPath) ?? 0, sections = props.studySources?.find(x => x.id === s.id)?.sections?.length;
      return <li key={s.id} draggable
        onDragStart={e => { e.dataTransfer.setData(SOURCE_DRAG, s.id); e.dataTransfer.effectAllowed = 'move'; }}
        onContextMenu={e => show(e, `${s.name} actions`, sourceMenu(s))}
        onKeyDown={e => { if ((e.key === 'Delete' || (e.key === 'Backspace' && (e.metaKey || e.ctrlKey))) && props.onDeleteSource && (e.target as HTMLElement).classList.contains('tl-file-open')) { e.preventDefault(); setConfirmDelete(s.id); } }}>
        <button className="tl-file-open" onClick={() => props.onOpenSource(s.id)}>
          <Cover source={s} />
          <span className="tl-row-text"><strong>{s.name}</strong><small>{[kindLabel(s), !!sections && `${sections} ${sections === 1 ? 'section' : 'sections'}`, upload && upload.status !== 'done' && preparationLabel(upload)].filter(Boolean).join(', ')}</small>
            {upload?.status === 'reading' && <span className="tl-reading"><LoadingCircle size={16} label={isPhotoSource(s.pdfPath) ? 'Transcribing photo' : 'Reading file'} /> <small className="fade-in fade-in-late">{upload.progress?.label}</small>
              {upload.progress?.fraction !== undefined && <progress className="sr-only" aria-label={`Reading ${s.name}`} value={upload.progress.fraction} max={1} />}</span>}</span>
          <span className="tl-row-end">{count ? `${count} ${count === 1 ? 'video' : 'videos'}` : ''}</span>
        </button>
        {props.heldPhotos?.includes(s.pdfPath) && !upload && <button className="tl-quiet" aria-label={`Transcribe ${s.name} again`} onClick={() => props.onTranscribe?.(s.pdfPath)}>Transcribe again</button>}
        {upload?.status === 'failed' && <button className="tl-quiet" aria-label={`Retry ${s.name}`} title={upload.failure?.reason} onClick={() => props.onRetryUpload?.(s.pdfPath)}>Retry</button>}
        <button className="tl-icon-button" aria-haspopup="menu" aria-label={`Actions for ${s.name}`} onClick={e => show(e.currentTarget, `${s.name} actions`, sourceMenu(s))}><Icon icon="more" size={18} /></button>
        {confirmDelete === s.id && <div className="tl-confirm" role="group" aria-label={`Delete ${s.name}`}><span>Remove {s.name} and its videos from Tangent? The file stays on your computer.</span>
          <button className="tl-primary" disabled={busy} onClick={() => void mutate(async () => { await props.onDeleteSource!(s.id); setConfirmDelete(null); })}>Delete</button><button className="tl-text-button" disabled={busy} onClick={() => setConfirmDelete(null)}>Keep</button></div>}
      </li>; })}
  </ul>;
  const alert = (error || props.error) && <div className="tl-error" role="alert">{error || props.error}{props.onRetry && <button className="tl-quiet" onClick={props.onRetry}>Try again</button>}</div>;
  const loading = props.loading && <div className="tl-loading">
    <p className="fade-in fade-in-late">{props.loading}</p>
    {scope.kind === 'home' ? <>
      <ChalkPlaceholder label={props.loading} shape="folder" count={3} className="tl-folders tl-loading-folders" />
      <ChalkPlaceholder shape="card" count={3} className="tl-videos" />
    </> : <ChalkPlaceholder label={props.loading} shape="row" count={4} />}
  </div>;
  const actions = { onOpen: props.onOpenVideo, onDelete: props.onDeleteVideo, onShowCourse: props.onOpenFolder };

  const groups = useMemo(() => scope.kind === 'home' ? [] : courseMap(props.studySources ?? [], videos), [props.studySources, videos, scope.kind]);
  if (scope.kind === 'home') return <div className={`tl-page${loading ? "" : " fade-in"}`}>
    <HomePage {...props} alert={alert} loadingView={loading} fileRows={fileRows} actions={actions}
      courses={folders.length > 0 && <section className="tl-section"><h2>Recent courses</h2><ul className="tl-folders" aria-label="Recent courses" onKeyDown={e => arrowFocus(e, '.tl-folder')}>{folders.slice(0, 3).map(c => {
        const made = videos.filter(v => props.appearances?.get(v.source.pdfPath)?.course?.id === c.id).length;
        return <li key={c.id}><button className="tl-folder tl-tint" title={c.name} style={colorStyle(c.color)} onClick={() => props.onOpenFolder(c.id)} onContextMenu={e => show(e, `${c.name} actions`, courseMenu(c, props.onFolderAction))} {...drop(c.id, c.id)}>
          <span className="tl-folder-back"><svg viewBox="0 0 112 15" fill="currentColor" aria-hidden="true"><path d="M0 15V13Q0 0 13 0H76C92 0 92 14 108 14H112V15Z" /></svg></span>
          <span className="tl-folder-card"><CourseDrawing drawing={courseDrawing(c.name, c.emoji)} size={40} stroke={2.4} /></span>
          <span className="tl-folder-front"><span className="tl-row-text"><strong>{c.name}</strong><small>{c.count} {c.count === 1 ? 'file' : 'files'}{made > 0 && `, ${made} ${made === 1 ? 'video' : 'videos'}`}</small></span>{c.pinned && <Icon icon="pin" size={15} />}</span></button></li>; })}</ul></section>} />
    {menu}
  </div>;

  const page = readCoursePage();
  const drawing = scope.kind === 'folder' ? courseDrawing(scope.course.name, scope.course.emoji) : courseDrawing(scope.name, scope.emoji);
  const showing = view === 'main' ? page : view;
  const counts = countStops(buildTrail(groups).filter(c => !c.extra).flatMap(c => c.stops));
  const playlist = page === 'playlist' ? coursePlaylist(videos, groups) : [];
  const lesson = resumeLesson(playlist);
  const pending = props.pendingSources?.filter(s => props.studySources?.some(x => x.id === s.id)) ?? [];
  const waitingSections = props.studySources?.some(s => !s.sections && (
    props.sectionsLoading || props.uploads?.some(u => u.path === s.pdfPath && isPreparing(u))));
  const unread = props.studySources?.filter(s => props.heldPhotos?.includes(s.pdfPath)) ?? [];
  const files = !props.studySources?.length ? 'No files yet' : `${props.studySources?.length ?? 0} ${props.studySources?.length === 1 ? 'file' : 'files'}`;
  return <div className="tl-page" style={colorStyle(scope.kind === 'folder' ? scope.course.color : scope.color)}>
    <PageHead title={scope.name} icon={scope.kind === 'course' ? <CourseDrawing drawing={drawing} size={44} stroke={2.3} /> : undefined}
      crumbs={scope.kind === 'folder' ? [{ label: scope.course.name, onClick: () => props.onOpenFolder(scope.course.id) }] : []}
      meta={props.loading ? '' : counts.all && showing !== 'sources' ? counts.made ? `${counts.made} of ${counts.all} sections made, ${counts.watched} watched` : `${counts.all} ${counts.all === 1 ? 'section' : 'sections'}, no videos yet. Tick a section to make the first one.` : files}>
      {page === 'playlist' && showing === 'playlist' && lesson >= 0 && <button className="tl-primary" onClick={() => props.onOpenVideo(playlist[lesson])}><Icon icon="play" size={16} />Resume lesson {lesson + 1}</button>}
      <button className="tl-icon-button tl-filled" aria-label="Search this course" title="Search" onClick={() => setFinding(true)}><Icon icon="search" size={18} /></button>
      <button className="tl-quiet" onClick={props.onAddFiles}><Icon icon="plus" size={17} />Add source</button>
      {scope.kind === 'course' && <button className="tl-quiet" onClick={() => props.onFolderAction({ kind: 'edit', folderId: scope.id })}><Icon icon="edit" size={16} />Edit course</button>}
      <button className="tl-icon-button tl-filled" aria-haspopup="menu" aria-label={scope.kind === 'course' ? 'Course actions' : 'Folder actions'} onClick={e => show(e.currentTarget, `${scope.name} actions`, scopeMenu())}><Icon icon="more" size={19} /></button>
    </PageHead>
    <div className="tl-tabs" role="group" aria-label="Course view">
      <button aria-pressed={showing === page} onClick={() => setView('main')}>{page === 'map' ? scope.kind === 'course' ? 'Course map' : 'Map' : 'Lessons'}</button>
      {page === 'playlist' && <button aria-pressed={showing === 'map'} onClick={() => setView('map')}>Make a video</button>}
      <button aria-pressed={showing === 'sources'} onClick={() => setView('sources')}>Sources</button>
    </div>
    {alert}
    {loading || <div className="fade-in">
      {showing !== 'sources' && unread.length > 0 && <div className="tl-unread"><span>{unread.length === 1 ? '1 photo has' : `${unread.length} photos have`} not been read yet, so {unread.length === 1 ? 'it is' : 'they are'} not on this page.</span>
        <button className="tl-quiet" onClick={() => unread.forEach(s => props.onTranscribe?.(s.pdfPath))}>Read {unread.length === 1 ? 'it' : 'them'}</button></div>}
      {showing !== 'sources' && pending.length > 0 && <div className="tl-pending">{fileRows(pending, 'Being read')}</div>}
      {showing === 'map' && (waitingSections || counts.all || groups.some(g => g.extra.length)
        ? <Trail key={scopeId} loading={waitingSections} course={scope.name} groups={groups} make={props.make} passageIds={props.passageIds} drawing={drawing} {...actions} onChoose={props.onChooseSections ?? props.onOpenSource} onOpenSource={props.onOpenSource} />
        : !groups.length ? <DropHere name={scope.name} onAddFiles={props.onAddFiles} />
          : !pending.length && <p className="tl-empty">No sections to show yet. Open a file under Sources to see what’s in it.</p>)}
      {showing === 'playlist' && (playlist.length ? <VideoList layout="playlist" videos={playlist} {...actions} appearances={props.appearances} label="Lessons" />
        : groups.length ? <p className="tl-empty">No lessons yet. Choose “Make a video” and tick a section.</p> : !pending.length && <DropHere name={scope.name} onAddFiles={props.onAddFiles} />)}
      {showing === 'sources' && <>
        {folders.length > 0 && <section className="tl-section"><h2>Folders</h2><ul className="tl-rows" aria-label="Folders">{folders.map(f => <li key={f.id} onContextMenu={e => show(e, `${f.name} actions`, folderMenu(f))} {...drop(f.id, f.id)}>
          <button className="tl-file-open" onClick={() => props.onOpenFolder(f.id)}><span className="tl-folder-icon"><Icon icon="folder" size={22} /></span><span className="tl-row-text"><strong>{f.name}</strong><small>{f.count} {f.count === 1 ? 'file' : 'files'}</small></span></button>
          <button className="tl-icon-button" aria-haspopup="menu" aria-label={`Actions for ${f.name}`} onClick={e => show(e.currentTarget, `${f.name} actions`, folderMenu(f))}><Icon icon="more" size={18} /></button></li>)}</ul></section>}
        <section className="tl-section" aria-label="Files"><h2>Files</h2>
          {sources.length ? fileRows(sources) : folders.length ? <p className="tl-empty">Nothing outside folders. Drop files here to add them to {scope.name}.</p> : <DropHere name={scope.name} onAddFiles={props.onAddFiles} />}</section>
      </>}
    </div>}
    {finding && <CourseSearch name={scope.name} sources={props.studySources ?? []} videos={videos} groups={groups} drawing={drawing} onClose={() => setFinding(false)}
      onVideo={props.onOpenVideo} onSource={props.onOpenSource} onSection={props.onChooseSections ?? props.onOpenSource} />}
    {menu}
  </div>;
}

function DropHere({ name, onAddFiles }: { name: string; onAddFiles: () => void }) {
  return <section className="tl-drop"><h2>Add something to learn from</h2><p>Drop a PDF, slides, a Word doc or photos anywhere in this window to add them to {name}.</p>
    <button className="tl-primary" onClick={onAddFiles}>Choose files</button></section>;
}

const FILTERS = [['all', 'All'], ['new', 'Not watched'], ['watched', 'Watched']] as const;
type Filter = typeof FILTERS[number][0];

function HomePage({ studySources = [], sources, videos, appearances, pendingSources = [], onAddFiles, onChooseSections, onOpenSource, courses, alert, loadingView, fileRows, actions }: LibraryViewProps & {
  courses: React.ReactNode;  alert: React.ReactNode; loadingView: React.ReactNode; fileRows: (files: SourceSummary[], label?: string) => React.ReactNode; actions: React.ComponentProps<typeof ResumeCard>['actions'];
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const query = searchQuery(search);
  const courseOf = (path: string) => appearances?.get(path)?.course;
  // Read on every render: coming back from the player must not show the old position.
  const resume = videos.flatMap(video => { const p = readWatchProgress(video.id); return p?.position && !p.watched ? [{ video, progress: p }] : []; }).sort((a, b) => b.progress.updatedAt - a.progress.updatedAt)[0];
  const add = <button className="tl-quiet" onClick={onAddFiles}><Icon icon="plus" size={17} />Add a textbook</button>;
  if (loadingView) return <><PageHead title="Home" />{alert}{loadingView}</>;
  if (!studySources.length && !videos.length && !courses) return <>
    <PageHead title="Welcome to Tangent" meta="Turn a textbook into short videos, drawn in chalk and read aloud." />{alert}
    <section className="tl-drop"><img className="tl-book" src={book} alt="" draggable={false} /><h2>Start with a textbook</h2><p>Drop a PDF, slides, a Word doc or photos anywhere in this window. Your files stay on this computer.</p>
      <button className="tl-primary" onClick={onAddFiles}><Icon icon="plus" size={17} />Choose files</button></section>
    <ol className="tl-steps"><li><h3>Tangent reads it</h3><p>A long book takes a few minutes. You’ll see its chapters when it’s done.</p></li><li><h3>You tick sections</h3><p>Pick one, or a few that belong together.</p></li><li><h3>It draws the video</h3><p>You can start watching while the rest is being drawn.</p></li></ol></>;
  const shown = videos.filter(v => (filter === 'all' || (filter === 'watched') === !!readWatchProgress(v.id)?.watched)
    && (!query || matchesSearch(query, v.title, courseOf(v.source.pdfPath)?.name)));
  const made = query ? courseMap(studySources, videos) : [];
  const unmade = made.flatMap((g: CourseGroup) => g.rows.flatMap(({ section, video }) => !video && matchesSearch(query, section.title) ? [{ source: g.source, section }] : [])).slice(0, 30);
  const loose = sources.filter(s => !pendingSources.some(p => p.id === s.id));
  return <>
    {resume && !query ? <><PageHead title="Pick up where you left off">{add}</PageHead>{alert}<ResumeCard {...resume} course={courseOf(resume.video.source.pdfPath)} actions={actions} /></>
      : <><PageHead title={query ? 'Search' : 'Home'}>{add}</PageHead>{alert}</>}
    {!query && courses}
    {pendingSources.length > 0 && !query && <section className="tl-pending" aria-label="Uploads">{fileRows(pendingSources, 'Being read')}</section>}
    <section aria-label="Video library">
      <div className="tl-tools"><h2>{query ? 'Videos' : 'Your videos'}</h2>
        <div className="tl-tabs" role="group" aria-label="Show videos">{FILTERS.map(([id, label]) => <button key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>)}</div>
        <label className="tl-find"><Icon icon="search" size={17} /><input type="search" aria-label="Search videos and sections" placeholder="Search videos and sections" value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => { if (e.key === 'Escape' && search) { e.stopPropagation(); setSearch(''); } }} /></label></div>
      {shown.length ? <VideoList key={`${filter}${query}`} videos={shown} {...actions} appearances={appearances} label="All videos" />
        : <p className="tl-empty" role="status">{query ? 'No matching videos.' : filter === 'watched' ? 'Nothing watched to the end yet.' : videos.length ? 'You’ve watched everything.' : 'No videos yet. Open a course and tick a section to make the first one.'}</p>}
    </section>
    {unmade.length > 0 && <section className="tl-section"><h2>Sections without a video</h2><ul className="tl-rows" aria-label="Sections without a video">{unmade.map(({ source, section }) => <li key={`${source.id}/${section.id}`}>
      <button className="tl-file-open" onClick={() => (onChooseSections ?? onOpenSource)(source.id, section.id)}><span className="tl-number">{splitTitle(section.title)[0]}</span><span className="tl-row-text"><strong>{splitTitle(section.title)[1]}</strong><small>{courseOf(source.pdfPath)?.name ?? source.name}</small></span><span className="tl-row-end">Make a video</span></button></li>)}</ul></section>}
    {loose.length > 0 && !query && <section className="tl-section" aria-label="Files"><h2>Files outside a course</h2>{fileRows(loose)}</section>}
  </>;
}

function ResumeCard({ video, progress, course, actions }: { video: VideoBundle; progress: WatchProgress; course?: { id: string; name: string; emoji?: string; color?: string }; actions: { onOpen: (video: VideoBundle) => void; onDelete?: (id: string) => Mutation; onShowCourse: (id: string) => void } }) {
  const said = useMemo(() => { try { return nowSayingAt(narrationLines(video.scenes), progress.position); } catch { return ''; } }, [video, progress.position]);
  const { show, menu } = useContextMenu();
  return <section className="tl-card tl-resume tl-tint" style={colorStyle(course?.color)} aria-label="Continue watching" onContextMenu={e => show(e, `${video.title} actions`, [{ label: 'Play', onSelect: () => actions.onOpen(video) }, ...(course ? [{ label: 'Show in course', onSelect: () => actions.onShowCourse(course.id) }] : [])])}>
    <button className="tl-resume-picture" tabIndex={-1} aria-hidden onClick={() => actions.onOpen(video)}><VideoThumb video={video} bar={false} drawing={courseDrawing(course?.name ?? '', course?.emoji)} /></button>
    <div>
      <p>{[course?.name, video.source.sectionTitle !== video.title && video.source.sectionTitle].filter(Boolean).join(', ')}</p>
      <h2>{video.title}</h2>{said && <q>“{said}”</q>}
      <progress className="tl-bar" value={progress.position / progress.duration} max={1} aria-label="Watch progress" />
      <div className="tl-resume-row"><button className="tl-primary" aria-label={`Resume ${video.title}`} onClick={() => actions.onOpen(video)}><Icon icon="play" size={16} />Resume</button><span>{minutesLeft(progress)} of {durationLabel(video)}</span></div>
    </div>{menu}</section>;
}
