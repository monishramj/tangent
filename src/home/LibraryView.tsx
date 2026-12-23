import { plainError } from '../plainError';
import { isPhotoSource } from "../gen/transcribe";
import { useEffect, useRef, useState } from 'react';
import { Add01Icon, File02Icon, Folder01Icon, FolderAddIcon, MoreHorizontalIcon, Upload04Icon } from '@hugeicons/core-free-icons';
import Icon from '@/components/Icon';
import Folder from '@/components/Folder';
import ShinyText from '@/components/ShinyText';
import { arrowFocus, useContextMenu, type MenuItem } from '@/components/ui/ContextMenu';
import { isOfficeSource } from '../storage/library';
import type { VideoBundle } from '../storage/videos';
import { readWatchProgress } from '../storage/watchProgress';
import { CourseMap, StudyDesk, courseMap, coursePlaylist, resumeLesson, type StudySource } from './StudyViews';
import VideoList, { type Appearances } from './VideoList';
import { readCoursePage } from './coursePage';
import type { LoadProgress } from '../library';
import { isPreparing, preparationLabel, type IngestItem } from './ingestQueue';
import FolderCompose, { type FolderComposeProps } from './FolderCompose';
import { SOURCE_DRAG, Toolbar, useSourceDrop, type FolderAction } from './Shell';
import './views.css';

export type SourceSummary = {
  id: string; name: string; pdfPath: string; folderId?: string | null;
  thumbnailUrl?: string; pageCount?: number;
};
/** Home, a course, or a folder inside a course. */
export type LibraryScope = { kind: 'home' } | { kind: 'course'; id: string; name: string; emoji?: string } | { kind: 'folder'; id: string; name: string; course: { id: string; name: string } };
export type MoveTarget = { id: string | null; name: string; indent?: boolean };
/** A course filter or a folder with source previews. */
export type FolderTile = { id: string; name: string; count: number; emoji?: string; previews?: { name: string; thumbnailUrl?: string }[] };
type Mutation = void | Promise<void>;
export type LibraryViewProps = {
  scope: LibraryScope;
  folders?: FolderTile[];
  courses?: FolderTile[];
  appearances?: Appearances;
  courseSources?: StudySource[];
  pendingSources?: SourceSummary[];
  onChooseSections?: (id: string, sectionId?: string) => void;
  sources: SourceSummary[]; videos: VideoBundle[];
  /** Files in the whole course or folder, its folders included. */
  fileCount?: number;
  videoCounts?: Map<string, number>; moveTargets?: MoveTarget[];
  onOpenFolder: (id: string) => void; onOpenSource: (id: string) => void; onOpenVideo: (video: VideoBundle) => void;
  onAddFiles: () => void; onFolderAction: (action: FolderAction) => void;
  uploads?: IngestItem<unknown>[]; onRetryUpload?: (path: string) => void;
  heldPhotos?: string[]; onTranscribe?: (path: string) => void;
  onMoveSource: (id: string, folderId: string | null) => Mutation;
  /** Removes a source and the videos made from it (the file on disk stays). */
  onDeleteSource?: (id: string) => Mutation;
  onDeleteVideo?: (id: string) => Mutation;
  /** Course/folder "Make a video": pick sections across its PDFs. */
  compose?: FolderComposeProps;
  loading?: string; progress?: LoadProgress; error?: string; onRetry?: () => void;
};

export const kindLabel = (s: SourceSummary) => /\.pptx$/i.test(s.pdfPath) ? 'Slides' : isOfficeSource(s.pdfPath) ? 'Document' : isPhotoSource(s.pdfPath) ? 'Photo' : `PDF${s.pageCount ? ` · ${s.pageCount} pages` : ''}`;

export function PreparationOverlay({ item }: { item?: IngestItem<unknown> }) {
  return isPreparing(item) ? <span className="tl-preparation-overlay" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="M16 4C9 3 4 9 4 16s5 12 12 12 12-5 12-12S23 4 16 4" /></svg></span> : null;
}

export default function LibraryView(props: LibraryViewProps) {
  const { scope, sources, videos, folders = [] } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [composing, setComposing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [showSources, setShowSources] = useState(false);
  const [allFolderVideos, setAllFolderVideos] = useState(false);
  const [perRow, setPerRow] = useState(4);
  const folderVideoRow = useRef<HTMLElement>(null);
  const showFolderVideos = scope.kind === 'folder' && videos.length > 0 && !composing && !props.loading;
  useEffect(() => {
    const row = folderVideoRow.current;
    if (!row || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setPerRow(Math.max(1, Math.floor((row.clientWidth + 8) / 228))));
    observer.observe(row);
    return () => observer.disconnect();
  }, [showFolderVideos]);
  const [opening, setOpening] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const { show, menu } = useContextMenu();
  const drop = useSourceDrop((id, target) => mutate(() => props.onMoveSource(id, target)));
  const scopeId = scope.kind === 'home' ? 'home' : scope.id;
  useEffect(() => { setError(''); setComposing(false); setConfirmDelete(null); setShowSources(false); setAllFolderVideos(false); }, [scopeId]);
  /** The folder opens (320 ms, as before), then the page changes. */
  const openTile = (id: string) => {
    if (opening) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true) { props.onOpenFolder(id); return; }
    setOpening(id);
    timer.current = setTimeout(() => { setOpening(null); props.onOpenFolder(id); }, 320);
  };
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
    ...(props.onDeleteSource ? ['separator' as const, { label: 'Delete…', onSelect: () => setConfirmDelete(s.id) }] : []),
  ];
  const folderMenu = (f: { id: string; name: string }): MenuItem[] => [
    { label: 'Open', onSelect: () => props.onOpenFolder(f.id) },
    { label: 'Rename folder', onSelect: () => props.onFolderAction({ kind: 'rename', folderId: f.id }) }, 'separator',
    { label: 'Delete folder…', onSelect: () => props.onFolderAction({ kind: 'delete', folderId: f.id }) },
  ];
  const scopeMenu = (): MenuItem[] => scope.kind === 'home' ? [] : scope.kind === 'course' ? [
    { label: 'New folder', onSelect: () => props.onFolderAction({ kind: 'create', parentId: scope.id }) },
    { label: 'Rename course', onSelect: () => props.onFolderAction({ kind: 'rename', folderId: scope.id }) }, 'separator',
    { label: 'Delete course…', onSelect: () => props.onFolderAction({ kind: 'delete', folderId: scope.id }) },
  ] : [
    { label: 'Rename folder', onSelect: () => props.onFolderAction({ kind: 'rename', folderId: scope.id }) }, 'separator',
    { label: 'Delete folder…', onSelect: () => props.onFolderAction({ kind: 'delete', folderId: scope.id }) },
  ];
  const fileRows = (files: SourceSummary[]) => <ul className="tl-files" aria-label="Reading material" onKeyDown={e => arrowFocus(e, '.tl-file-open')}>
            {files.map(s => { const upload = props.uploads?.find(item => item.path === s.pdfPath); const count = props.videoCounts?.get(s.pdfPath) ?? 0; return <li key={s.id} draggable
              onDragStart={e => { e.dataTransfer.setData(SOURCE_DRAG, s.id); e.dataTransfer.effectAllowed = 'move'; }}
              onContextMenu={e => show(e, `${s.name} actions`, sourceMenu(s))}
              onKeyDown={e => { if ((e.key === 'Delete' || (e.key === 'Backspace' && (e.metaKey || e.ctrlKey))) && props.onDeleteSource && (e.target as HTMLElement).classList.contains('tl-file-open')) { e.preventDefault(); setConfirmDelete(s.id); } }}>
              <button className="tl-file-open" onClick={() => props.onOpenSource(s.id)}>
                <span className="tl-file-icon">{s.thumbnailUrl ? <img src={s.thumbnailUrl} alt="" draggable={false} /> : <Icon icon={File02Icon} size={18} />}<PreparationOverlay item={upload} /></span>
                <span><strong>{s.name}</strong><small>{kindLabel(s)}{upload && ` · ${preparationLabel(upload)}`}</small>{upload?.status === 'reading' && <span className="tl-loading" role="status"><progress aria-label={`Reading ${s.name}`} value={upload.progress?.fraction} max={1} /><small>{upload.progress?.label}</small></span>}</span>
                <span className="tl-file-meta">{count ? `${count} ${count === 1 ? 'video' : 'videos'}` : ''}</span>
              </button>
              {props.heldPhotos?.includes(s.pdfPath) && !upload && <button className="tl-text-button" aria-label={`Transcribe ${s.name} again`} onClick={() => props.onTranscribe?.(s.pdfPath)}>Transcribe again</button>}
              {upload?.status === 'failed' && <button className="tl-text-button" aria-label={`Retry ${s.name}`} title={upload.error} onClick={() => props.onRetryUpload?.(s.pdfPath)}>Retry</button>}
              <button className="tl-icon-button" aria-haspopup="menu" aria-label={`Actions for ${s.name}`} onClick={e => show(e.currentTarget, `${s.name} actions`, sourceMenu(s))}><Icon icon={MoreHorizontalIcon} size={16} /></button>
              {confirmDelete === s.id && <div className="tl-confirm tl-source-confirm" role="group" aria-label={`Delete ${s.name}`}><span>Remove {s.name} and its videos from Tangent? The file stays on your computer.</span>
                <button className="tl-text-button" disabled={busy} onClick={() => void mutate(async () => { await props.onDeleteSource!(s.id); setConfirmDelete(null); })}>Delete</button><button className="tl-text-button" disabled={busy} onClick={() => setConfirmDelete(null)}>Keep</button></div>}
            </li>; })}
          </ul>;
  const loosePending = props.pendingSources?.filter(s => sources.some(source => source.id === s.id)) ?? [];
  const coursePending = props.pendingSources?.filter(s => !loosePending.includes(s)) ?? [];
  const looseFailed = loosePending.filter(s => props.uploads?.some(item => item.path === s.pdfPath && item.status === 'failed')).length;
  const loosePreparing = loosePending.length - looseFailed;
  const canCompose = !!props.compose?.sources.some(s => s.sections?.length);
  const title = scope.kind === 'home' ? 'All videos' : scope.name;
  const coursePage = readCoursePage();
  const groups = scope.kind === 'course' ? courseMap(props.courseSources ?? sources, videos) : [];
  const rows = groups.flatMap(group => group.rows);
  const made = rows.filter(row => row.video);
  const watched = made.filter(row => row.video && readWatchProgress(row.video.id)?.watched).length;
  const playlist = scope.kind === 'course' && coursePage === 'playlist' ? coursePlaylist(videos, groups) : [];
  const lesson = resumeLesson(playlist);
  const count = props.fileCount ?? sources.length;
  const meta = scope.kind === 'course' && coursePage === 'map' && !showSources && rows.length > 0
    ? `${made.length} of ${rows.length} sections made · ${watched} watched`
    : `${count} ${count === 1 ? 'file' : 'files'}${folders.length ? ` · ${folders.length} ${folders.length === 1 ? 'folder' : 'folders'}` : ''}`;
  return <div className="tl-page">
    <Toolbar crumbs={scope.kind === 'folder' ? [{ label: scope.course.name, onClick: () => props.onOpenFolder(scope.course.id) }] : []}>
      {scope.kind !== 'home' && !composing && <button className="tl-primary" disabled={!canCompose} title={canCompose ? undefined : 'Add a PDF that has finished reading first'} onClick={() => setComposing(true)}>Make a video</button>}
      <button className="tl-quiet" onClick={props.onAddFiles}><Icon icon={Upload04Icon} size={15} />{scope.kind === 'course' ? 'Add source' : 'Add files'}</button>
      {scope.kind === 'course' && <button className="tl-icon-button" aria-label="New folder" title="New folder" onClick={() => props.onFolderAction({ kind: 'create', parentId: scope.id })}><Icon icon={FolderAddIcon} size={17} /></button>}
      {scope.kind !== 'home' && <button className="tl-icon-button" aria-haspopup="menu" aria-label={scope.kind === 'course' ? 'Course actions' : 'Folder actions'} onClick={e => show(e.currentTarget, `${scope.name} actions`, scopeMenu())}><Icon icon={MoreHorizontalIcon} size={17} /></button>}
    </Toolbar>
    <div className="tl-heading"><h1>{scope.kind === 'course' && <span className="tl-heading-emoji" aria-hidden>{scope.emoji || '📚'}</span>}{scope.kind === 'folder' && <span className="tl-heading-icon" aria-hidden><Icon icon={Folder01Icon} size={20} /></span>}{title}</h1>{scope.kind !== 'home' && <p>{meta}</p>}</div>
    {scope.kind === 'course' && !composing && <div className="tl-course-nav">
      <div className="tl-chips" role="group" aria-label="Course view">
        <button className="tl-quiet" aria-pressed={!showSources} onClick={() => setShowSources(false)}>{coursePage === 'map' ? 'Course map' : 'Lessons'}</button>
        <button className="tl-quiet" aria-pressed={showSources} onClick={() => setShowSources(true)}>Sources</button>
      </div>
      {!showSources && lesson >= 0 && <button className="tl-primary" onClick={() => props.onOpenVideo(playlist[lesson])}>Resume lesson {lesson + 1}</button>}
    </div>}
    {(error || props.error) && <div className="tl-error" role="alert">{error || props.error}{props.onRetry && <button className="tl-text-button" onClick={props.onRetry}>Try again</button>}</div>}
    {props.loading ? <div className="tl-loading" role="status"><ShinyText text={props.loading} color="#999" shineColor="#fff" />{props.progress && <><progress aria-label="Reading PDF" value={props.progress.fraction} max={1} /><small>{props.progress.label}</small></>}</div>
      : composing && props.compose ? <FolderCompose {...props.compose} onCancel={() => setComposing(false)} />
      : <>
        {scope.kind === 'home' && <StudyDesk courses={props.courses ?? []} appearances={props.appearances ?? new Map()} videos={videos}
          onOpen={props.onOpenVideo} onDelete={props.onDeleteVideo} uploads={!!props.pendingSources?.length && <section className="tl-section" aria-label="Uploads">
            <h2>Uploads</h2>
            {!!loosePending.length && <a className="tl-text-button" href="#tl-loose-files">
              {[loosePreparing > 0 && `${loosePreparing} preparing`, looseFailed > 0 && `${looseFailed} failed`].filter(Boolean).join(' · ')} (files outside courses)
            </a>}
            {!!coursePending.length && fileRows(coursePending)}
          </section>} />}
        {scope.kind === 'course' && !showSources && (coursePage === 'map'
          ? <CourseMap groups={groups} onOpen={props.onOpenVideo} onDelete={props.onDeleteVideo} onChoose={props.onChooseSections ?? props.onOpenSource} />
          : playlist.length
            ? <VideoList layout="playlist" videos={playlist} appearances={props.appearances} onOpen={props.onOpenVideo} onDelete={props.onDeleteVideo} label="Lessons" />
            : <p className="tl-empty">No lessons yet.</p>)}
        {showFolderVideos && <section className="tl-section" ref={folderVideoRow}>
          <div className="tl-section-head"><h2>Videos</h2>
            {videos.length > perRow && <button className="tl-text-button" aria-expanded={allFolderVideos} onClick={() => setAllFolderVideos(value => !value)}>{allFolderVideos ? 'Show fewer' : `Show all ${videos.length}`}</button>}
          </div>
          <VideoList layout="folder" videos={allFolderVideos ? videos : videos.slice(0, perRow)} onOpen={props.onOpenVideo} onDelete={props.onDeleteVideo} label={`Videos in ${title}`} />
        </section>}
        {(scope.kind !== 'course' || showSources) && <>
        {folders.length > 0 && <section className="tl-section"><h2>Folders</h2>
          <ul className="tl-shelf" aria-label="Folders">{folders.map(f => <li key={f.id} className={`tl-shelf-book${opening === f.id ? ' tl-opening' : ''}`}
            onContextMenu={e => show(e, `${f.name} actions`, folderMenu(f))} {...drop(f.id, f.id)}>
            <Folder decorative label={f.name} cover={f.emoji ? <span className="tl-folder-emoji">{f.emoji}</span> : undefined} mode="book" layout="stack" variant="matte" color="#393939" paperColor="#d6d3cb" size={0.6}
              items={(f.previews ?? []).slice(0, 3).map(p => ({ title: p.name, content: <span className="tl-preview-page">{p.thumbnailUrl ? <img src={p.thumbnailUrl} alt="" draggable={false} /> : <Icon icon={File02Icon} size={20} />}</span> }))}
              open={opening === f.id} peek intro={false} tilt={1} bounce={0.1} draggable={false} zoomOnClick={false} closeOnOutsideClick={false} onOpenChange={o => { if (o) openTile(f.id); }} />
            <button className="tl-book-caption" onClick={() => openTile(f.id)}><strong>{f.name}</strong><small>{f.count} {f.count === 1 ? 'file' : 'files'}</small></button>
          </li>)}</ul>
        </section>}
        <section className="tl-section" aria-label="Files" id={scope.kind === 'home' ? 'tl-loose-files' : undefined} tabIndex={scope.kind === 'home' ? -1 : undefined}>
          <h2>{scope.kind === 'home' ? 'Not in a course' : 'Files'}</h2>
          {sources.length ? fileRows(sources) : folders.length ? <p className="tl-empty">{`Nothing outside folders. Drop files here to add them to ${title}.`}</p> : <div className="tl-empty-drop"><Icon icon={Upload04Icon} size={22} /><strong>Drop a PDF, slides, a Word doc, or photos</strong>
            <span>{scope.kind === 'home' ? 'Drop them anywhere in this window, or add a course from the sidebar first.' : `Drop them anywhere in this window to add them to ${scope.name}.`}</span>
            <button className="tl-quiet" onClick={props.onAddFiles}>Choose files <Icon icon={Add01Icon} size={15} /></button></div>}
        </section>
        </>}
      </>}
    {menu}
  </div>;
}
