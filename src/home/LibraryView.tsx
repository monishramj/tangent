import { plainError } from '../plainError';
import { isPhotoSource } from "../gen/transcribe";
import useKeybinds from '@/hooks/useKeybinds';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Add01Icon, Search01Icon, LibraryIcon, Folder01Icon, Video01Icon, File02Icon, MoreHorizontalIcon, PlayIcon, Upload04Icon, SortingAZ01Icon } from '@hugeicons/core-free-icons';
import { getBinding, displayBinding } from '../keybinds';
import Icon from '@/components/Icon';
import { Settings01Icon } from '@hugeicons/core-free-icons';
import TextField from '@/components/ui/TextField';
import Menu from '@/components/ui/Menu';
import { isOfficeSource } from '../storage/library';
import { videoDuration, type VideoBundle } from '../storage/videos';
import type { LoadProgress } from '../library';
import { isPreparing, preparationLabel, type IngestItem } from './ingestQueue';
import logo from '../../assets/tangent-icon.png';
import FolderCompose, { type FolderComposeProps } from './FolderCompose';
import FolderShelf from './FolderShelf';
import './views.css';

export type SourceSummary = {
  id: string; name: string; pdfPath: string; folderId?: string | null;
  thumbnailUrl?: string; pageCount?: number;
};
export type FolderSummary = {
  id: string; name: string; emoji?: string; sourceCount: number;
  sources?: { name: string; pdfPath?: string; thumbnailUrl?: string }[];
};
type Mutation = void | Promise<void>;
export type LibraryViewProps = {
  shortcutsActive?: boolean;
  folders: FolderSummary[]; sources: SourceSummary[]; videos: VideoBundle[]; folder?: FolderSummary;
  onOpenFolder: (id: string) => void; onBack: () => void; onHome?: () => void; onSettings?: () => void;
  onOpenSource: (id: string) => void; onOpenVideo: (video: VideoBundle) => void;
  onChoosePdf: () => void; onDropFiles: (files: File[]) => void;
  uploads?: IngestItem<unknown>[]; onRetryUpload?: (path: string) => void;
  heldPhotos?: string[]; onTranscribe?: (path: string) => void;
  onCreateFolder: (name: string, emoji?: string) => Mutation;
  onRenameFolder: (id: string, name: string) => Mutation;
  onDeleteFolder: (id: string) => Mutation;
  onMoveSource: (id: string, folderId: string | null) => Mutation;
  /** Removes a source and the videos made from it (the file on disk stays). */
  onDeleteSource?: (id: string) => Mutation;
  onDeleteVideo?: (id: string) => Mutation;
  /** Folder page "Make a video": pick sections across the folder's PDFs. */
  compose?: FolderComposeProps;
  over?: boolean; loading?: string; progress?: LoadProgress; error?: string; onRetry?: () => void;
};

export function LibraryShell({ children, onHome, onSettings, wide = false }: { children: ReactNode; onHome: () => void; onSettings?: () => void; wide?: boolean }) {
  return <main className="tl-library"><div className={`tl-wrap ${wide ? 'tl-wide' : ''}`}>
    <header className="tl-header"><button className="tl-wordmark" onClick={onHome} aria-label="Tangent home"><img src={logo} alt="" />Tangent</button>{onSettings && <button type="button" aria-label="Settings" onClick={onSettings} className="tl-icon-button"><Icon icon={Settings01Icon} size={20} /></button>}</header>
    {children}
  </div></main>;
}

const duration = (v: VideoBundle) => { const seconds = Math.floor(videoDuration(v)); return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`; };
const videoMeta = (v: VideoBundle) => `${duration(v)} · ${new Date(v.createdAt).toLocaleDateString()}${v.complete ? '' : ' · Partial'}`;

export function VideoList({ videos, onOpen, onDelete, label = 'Recent videos' }: {
  videos: VideoBundle[]; onOpen: (video: VideoBundle) => void; onDelete?: (id: string) => Mutation; label?: string;
}) {
  const [confirm, setConfirm] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const remove = async (id: string) => {
    setDeleting(true); setError('');
    try { await onDelete?.(id); setConfirm(null); } catch (e) { setError(`Couldn't delete the video. ${plainError(e)}`); }
    finally { setDeleting(false); }
  };
  if (!videos.length) return <p className="tl-empty">{label === 'Recent videos' ? 'No recent videos yet.' : 'No videos from this source yet.'}</p>;
  return <><ul className="tl-video-list" aria-label={label}>{videos.map(v => <li key={v.id}>
    <div className="tl-video-row"><button className="tl-video-open" onClick={() => onOpen(v)}><span className="tl-play"><Icon icon={PlayIcon} size={18} /></span><span><strong>{v.title}</strong><small>{videoMeta(v)}</small></span></button>
      {onDelete && <button className="tl-icon-button" aria-label={`Delete ${v.title}`} onClick={() => { setConfirm(v.id); setError(''); }}><Icon icon={MoreHorizontalIcon} size={18} /></button>}</div>
    {confirm === v.id && <div className="tl-confirm"><span>Delete this saved video?</span><button className="tl-text-button" disabled={deleting} onClick={() => void remove(v.id)}>Confirm delete</button><button className="tl-text-button" disabled={deleting} onClick={() => setConfirm(null)}>Keep</button></div>}
  </li>)}</ul>{error && <p className="tl-error" role="alert">{error}</p>}</>;
}

export function PreparationOverlay({ item }: { item?: IngestItem<unknown> }) {
  return isPreparing(item) ? <span className="tl-preparation-overlay" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="M16 4C9 3 4 9 4 16s5 12 12 12 12-5 12-12S23 4 16 4" /></svg></span> : null;
}

export default function LibraryView(props: LibraryViewProps) {
  const { folders, folder, onBack, onOpenFolder, onOpenSource, onOpenVideo } = props;
  const [view, setView] = useState<'library' | 'videos' | 'loose'>('library');
  const [query, setQuery] = useState('');
  const [alphabetical, setAlphabetical] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const findKey = getBinding('findLibrary')[0];
  const needle = query.trim().toLocaleLowerCase();
  const matches = (text: string) => text.toLocaleLowerCase().includes(needle);
  const names = new Map(folders.map(f => [f.id, f.name]));
  const sources = props.sources.filter(s => (view !== 'loose' || !s.folderId) &&
    (matches(s.name) || matches(names.get(s.folderId ?? '') ?? '')));
  if (alphabetical) sources.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  else sources.reverse();
  const videos = props.videos.filter(v => matches(v.title) || matches(v.source.sectionTitle ?? ""));
  const [form, setForm] = useState<'create' | 'rename' | 'delete' | null>(null);
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('📚');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [composing, setComposing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const reset = () => {
    setForm(null); setError(''); setComposing(false); setConfirmDelete(null); setQuery('');
    scroller.current?.scrollTo?.({ top: 0 });
  };
  useEffect(reset, [folder?.id]);
  const switchView = (next: typeof view) => {
    reset(); setView(next);
    if (folder) (props.onHome ?? onBack)();
  };
  const home = () => switchView('library');
  const choose = () => {
    setQuery('');
    if (view === 'videos') setView('library');
    if ('__TAURI_INTERNALS__' in window) props.onChoosePdf();
    else input.current?.click();
  };
  const mutate = async (action: () => Mutation) => {
    setBusy(true); setError('');
    try { await action(); setForm(null); } catch (e) { setError(plainError(e)); }
    finally { setBusy(false); }
  };
  const startForm = (kind: 'create' | 'rename' | 'delete') => { setForm(kind); setName(kind === 'rename' ? folder?.name ?? '' : ''); setEmoji('📚'); setError(''); };
  useKeybinds({
    newFolder: () => startForm('create'),
    choosePdfs: composing ? undefined : choose,
    findLibrary: composing ? undefined : () => { search.current?.focus(); search.current?.select(); },
  }, props.shortcutsActive ?? true);
  const empty = !props.sources.length && !props.videos.length && (!!folder || !folders.length);
  const title = folder?.name ?? (view === 'loose' ? 'Unfiled' : view);
  return <main className="tl-library tl-workspace">
    <nav className="tl-sidebar" aria-label="Library navigation">
      <button className="tl-wordmark" onClick={home} aria-label="Tangent home"><img src={logo} alt="" />Tangent</button>
      {([['library', 'Library', LibraryIcon], ['videos', 'Videos', Video01Icon], ['loose', 'Unfiled', File02Icon]] as const).map(([key, label, icon]) =>
        <button key={key} aria-current={!folder && view === key ? 'page' : undefined} onClick={() => switchView(key)}><Icon icon={icon} size={18} />{label}</button>)}
      <div className="tl-folder-head">Folders<button aria-label="New folder" title="New folder" onClick={() => startForm('create')}><Icon icon={Add01Icon} size={16} /></button></div>
      <div className="tl-folders">{folders.map(f =>
        <button key={f.id} aria-label={f.name + ' folder'} title={f.name} aria-current={folder?.id === f.id ? 'page' : undefined}
          onClick={() => { reset(); setView('library'); onOpenFolder(f.id); }}>
          {f.emoji && f.emoji !== '📚' ? <span className="tl-folder-emoji" aria-hidden>{f.emoji}</span> : <Icon icon={Folder01Icon} size={18} />}
          <span className="tl-truncate">{f.name}</span><small>{f.sourceCount}</small>
        </button>)}
        {!folders.length && <button className="tl-create" onClick={() => startForm('create')}>Create your first folder</button>}
      </div>
      {props.onSettings && <button className="tl-settings-link" onClick={props.onSettings}><Icon icon={Settings01Icon} size={18} />Settings</button>}
    </nav>
    <div ref={scroller} className="tl-desk"
      onDragOver={e => { if (!composing) { e.preventDefault(); setDragOver(true); } }}
      onDragLeave={e => { if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDragOver(false); }}
      onDrop={e => {
        e.preventDefault(); setDragOver(false);
        if (composing || props.loading) return;
        setQuery(''); setView('library'); props.onDropFiles(Array.from(e.dataTransfer.files ?? []));
      }}>
      <header className="tl-tools">
        <div className="tl-path">
          {folder && <><button aria-label="Back to library" onClick={home}>Library</button><span aria-hidden>/</span></>}
          <h1 className="tl-truncate" title={title}>{title}</h1>
        </div>
        {!composing && <label className="tl-search"><Icon icon={Search01Icon} size={17} />
          <input ref={search} type="search" aria-label="Search library" placeholder={folder ? 'Search this folder' : view === 'videos' ? 'Search videos' : view === 'loose' ? 'Search unfiled sources' : 'Search library'}
            value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setQuery(''); }} />
          {!query && findKey && <kbd>{displayBinding(findKey)}</kbd>}
        </label>}
        {!composing && <button className="tl-primary" disabled={!!props.loading} onClick={choose}><Icon icon={Add01Icon} size={16} />Import files</button>}
      </header>
      <div className="tl-content">
        {folder && <div className="tl-heading">
          <span className="tl-folder-count">{sources.length} {sources.length === 1 ? 'source' : 'sources'} · {videos.length} {videos.length === 1 ? 'video' : 'videos'}</span>
          <div className="tl-heading-actions">{props.compose && !composing && <button className="tl-primary" disabled={!props.compose.sources.some(s => s.sections?.length)} onClick={() => setComposing(true)}>Make a video <Icon icon={Add01Icon} size={16} /></button>}<Menu label="Folder actions" trigger={<Icon icon={MoreHorizontalIcon} size={20} />}><button role="menuitem" tabIndex={-1} onClick={() => startForm('rename')}>Rename folder</button><button role="menuitem" tabIndex={-1} onClick={() => startForm('delete')}>Delete folder</button></Menu></div>
        </div>}
      {form && <section className="tl-form" aria-label={form === 'create' ? 'Create folder' : form === 'rename' ? 'Rename folder' : 'Delete folder'}>
        {form === 'delete' && folder ? <><p>Delete “{folder.name}”? Its files will stay in your library.</p><div className="tl-form-actions"><button className="tl-primary" disabled={busy} onClick={() => void mutate(() => props.onDeleteFolder(folder.id))}>Delete folder</button><button className="tl-text-button" disabled={busy} onClick={() => setForm(null)}>Cancel</button></div></>
          : <form onSubmit={e => { e.preventDefault(); if (!name.trim()) return; void mutate(() => form === 'create' ? props.onCreateFolder(name.trim(), emoji.trim() || '📚') : props.onRenameFolder(folder!.id, name.trim())); }}>
            <label>Folder name<TextField autoFocus required maxLength={100} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. CS 251" /></label>
            {form === 'create' && <label className="tl-emoji-input">Emoji<TextField aria-label="Folder emoji" maxLength={16} value={emoji} onChange={e => setEmoji(e.target.value)} /></label>}
            <div className="tl-form-actions"><button className="tl-primary" disabled={busy || !name.trim()}>{form === 'create' ? 'Create folder' : 'Save name'}</button><button type="button" className="tl-text-button" disabled={busy} onClick={() => setForm(null)}>Cancel</button></div>
          </form>}
      </section>}
      {(error || props.error) && <div className="tl-error" role="alert">{error || props.error}{props.onRetry && <button className="tl-text-button" onClick={props.onRetry}>Try again</button>}</div>}
      {folder && composing && props.compose && <FolderCompose {...props.compose} onCancel={() => setComposing(false)} />}
      {!composing && <>
        <div data-testid="dropzone" className="tl-drop" data-over={dragOver || props.over || undefined}
          hidden={!dragOver && !props.over && !props.loading && (!empty || view === 'videos' || !!needle)}>
          {props.loading ? <div className="tl-loading" role="status">{props.loading}{props.progress && <><progress aria-label="Reading PDF" value={props.progress.fraction} max={1} /><small>{props.progress.label}</small></>}</div>
            : <button onClick={choose}><Icon icon={Upload04Icon} size={22} /><span><strong>Drop files here or browse</strong><small>PDF, PowerPoint, Word or photos</small></span></button>}
          <input ref={input} type="file" multiple accept=".jpg,.jpeg,.png,.heic,.webp,application/pdf,.pdf,.pptx,.docx,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden onChange={e => { props.onDropFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
        </div>
        {!needle && !folder && view === 'library' && folders.length > 0 && <FolderShelf folders={folders} open={onOpenFolder} />}
        {needle && !folder && view === 'library' && folders.some(f => matches(f.name)) &&
          <div className="tl-hits">{folders.filter(f => matches(f.name)).map(f =>
            <button key={f.id} className="tl-quiet" onClick={() => onOpenFolder(f.id)}><Icon icon={Folder01Icon} size={16} />{f.name}</button>)}</div>}
        {(!empty || !!needle || view !== 'library') && <div className={view === 'library' ? 'tl-library-columns' : ''}>
          {view !== 'videos' && <section className="tl-section">
            <div className="tl-list-head"><h2>Sources <small>{sources.length}</small></h2>
              <button title={alphabetical ? "Show newest first" : "Sort by name"} onClick={() => setAlphabetical(!alphabetical)} className="tl-text-button" aria-pressed={alphabetical} aria-label="Sort by name"><Icon icon={SortingAZ01Icon} size={16} />{alphabetical ? 'Name' : 'Newest'}</button>
            </div>{sourceList()}</section>}
          {view !== 'loose' && <section className="tl-section">
            {view === 'library' && <div className="tl-list-head"><h2>{needle ? 'Videos' : 'Recent videos'} <small>{videos.length}</small></h2></div>}
            {needle && !videos.length ? <p className="tl-empty">No matching videos.</p> : <VideoList videos={videos} onOpen={onOpenVideo} onDelete={props.onDeleteVideo} />}
          </section>}
        </div>}
      </>}
      </div>
    </div>
  </main>;

  function sourceList() {
    if (!sources.length) return <p className="tl-empty">{needle ? 'No matching sources.' : 'Import a file to start making videos.'}</p>;
    return <ul className="tl-files" aria-label="Reading material">{sources.map(s => {
      const upload = props.uploads?.find(item => item.path === s.pdfPath);
      return <li key={s.id}>
      <button className="tl-file-open" title={s.name} onClick={() => onOpenSource(s.id)}><span className="tl-file-icon">{s.thumbnailUrl ? <img src={s.thumbnailUrl} alt="" /> : <Icon icon={File02Icon} size={21} />}<PreparationOverlay item={upload} /></span><span><strong>{s.name}</strong><small>{/\.pptx$/i.test(s.pdfPath) ? 'Slides' : isOfficeSource(s.pdfPath) ? 'Document' : isPhotoSource(s.pdfPath) ? 'Photo' : `PDF${s.pageCount ? ` · ${s.pageCount} pages` : ''}`}{upload && ` · ${preparationLabel(upload)}`}</small>{upload?.status === 'reading' && <span className="tl-loading" role="status"><progress aria-label={`Reading ${s.name}`} value={upload.progress?.fraction} max={1} /><small>{upload.progress?.label}</small></span>}</span>{!folder && s.folderId && <span className="tl-location"><Icon icon={Folder01Icon} size={15} /><span className="tl-truncate">{names.get(s.folderId)}</span></span>}</button>
      {props.heldPhotos?.includes(s.pdfPath) && !upload && <button className="tl-text-button" aria-label={`Transcribe ${s.name} again`} onClick={() => props.onTranscribe?.(s.pdfPath)}>Transcribe again</button>}
      {upload?.status === 'failed' && <button className="tl-text-button" aria-label={`Retry ${s.name}`} title={upload.error} onClick={() => props.onRetryUpload?.(s.pdfPath)}>Retry</button>}
      {/* Plain menu items, not a <select>: a native picker steals focus and the popup closed before a choice landed. */}
      <Menu label={`Actions for ${s.name}`} menuLabel={`${s.name} actions`} trigger={<Icon icon={MoreHorizontalIcon} size={18} />}>
        <span className="ui-menu-heading">Move to folder</span>
        {[{ id: '', name: 'No folder' }, ...folders].map(f => <button key={f.id || 'none'} type="button" role="menuitemradio" aria-checked={(s.folderId ?? '') === f.id} tabIndex={-1} disabled={busy}
          onClick={() => { if ((s.folderId ?? '') !== f.id) void mutate(() => props.onMoveSource(s.id, f.id || null)); }}>{f.name}{(s.folderId ?? '') === f.id && <span aria-hidden>✓</span>}</button>)}
        {props.onDeleteSource && <><span className="ui-menu-rule" role="separator" /><button type="button" role="menuitem" tabIndex={-1} onClick={() => setConfirmDelete(s.id)}>Delete…</button></>}
      </Menu>
      {confirmDelete === s.id && <div className="tl-confirm tl-source-confirm" role="group" aria-label={`Delete ${s.name}`}><span>Remove {s.name} and its videos from Tangent? The file stays on your computer.</span>
        <button className="tl-text-button" disabled={busy} onClick={() => void mutate(async () => { await props.onDeleteSource!(s.id); setConfirmDelete(null); })}>Delete</button><button className="tl-text-button" disabled={busy} onClick={() => setConfirmDelete(null)}>Keep</button></div>}
    </li>; })}</ul>;
  }
}
