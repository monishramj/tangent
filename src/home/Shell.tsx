import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Add01Icon, ArrowRight01Icon, Folder01Icon, Home01Icon, Settings01Icon } from '@hugeicons/core-free-icons';
import Icon from '@/components/Icon';
import TextField from '@/components/ui/TextField';
import { arrowFocus, useContextMenu } from '@/components/ui/ContextMenu';
import { plainError } from '../plainError';
import logo from '../../assets/tangent-icon.png';

/** dataTransfer type for a PDF row dragged onto a course or folder. */
export const SOURCE_DRAG = 'application/x-tangent-source';
export const isSourceDrag = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes(SOURCE_DRAG);

export type CourseNode = { id: string; name: string; emoji: string; count: number; folders: { id: string; name: string; count: number }[] };
export type FolderAction = { kind: 'create'; parentId: string | null } | { kind: 'rename' | 'delete'; folderId: string };
type Mutation = void | Promise<void>;

/** Drop-target props for anything a PDF row can be dragged onto. */
export function useSourceDrop(onDrop: (sourceId: string, folderId: string | null) => Mutation) {
  const [over, setOver] = useState<string | null>(null);
  return (key: string, folderId: string | null) => ({
    'data-drop-over': over === key || undefined,
    onDragOver: (e: DragEvent) => { if (!isSourceDrag(e)) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move'; setOver(key); },
    onDragLeave: () => setOver(current => current === key ? null : current),
    onDrop: (e: DragEvent) => { if (!isSourceDrag(e)) return; e.preventDefault(); e.stopPropagation(); setOver(null); const id = e.dataTransfer.getData(SOURCE_DRAG); if (id) void onDrop(id, folderId); },
  });
}

export function Sidebar({ courses, active, preparing = 0, onHome, onOpenFolder, onSettings, onFolderAction, onDropSource }: {
  courses: CourseNode[]; active: string; preparing?: number;
  onHome: () => void; onOpenFolder: (id: string) => void; onSettings: () => void;
  onFolderAction: (action: FolderAction) => void; onDropSource: (sourceId: string, folderId: string | null) => Mutation;
}) {
  const { show, menu } = useContextMenu();
  const drop = useSourceDrop(onDropSource);
  const current = (key: string) => active === key ? 'page' as const : undefined;
  return <nav className="tl-sidebar" aria-label="Library" onKeyDown={e => arrowFocus(e, '.tl-side-item')}>
    <div className="tl-side-brand"><img src={logo} alt="" />tangent</div>
    <button className="tl-side-item" aria-current={current('home')} onClick={onHome} {...drop('home', null)}><Icon icon={Home01Icon} size={16} />Home</button>
    <div className="tl-side-label"><span>Courses</span><button className="tl-side-add" aria-label="New course" title="New course" onClick={() => onFolderAction({ kind: 'create', parentId: null })}><Icon icon={Add01Icon} size={14} /></button></div>
    {courses.length ? <ul className="tl-side-tree">{courses.map(c => <li key={c.id}>
      <button className="tl-side-item" aria-current={current(c.id)} onClick={() => onOpenFolder(c.id)} {...drop(c.id, c.id)}
        onContextMenu={e => show(e, `${c.name} actions`, [
          { label: 'New folder', onSelect: () => onFolderAction({ kind: 'create', parentId: c.id }) },
          { label: 'Rename course', onSelect: () => onFolderAction({ kind: 'rename', folderId: c.id }) }, 'separator',
          { label: 'Delete course…', onSelect: () => onFolderAction({ kind: 'delete', folderId: c.id }) },
        ])}>
        <span className="tl-side-emoji" aria-hidden>{c.emoji || '📚'}</span><span className="tl-side-name">{c.name}</span><small aria-hidden>{c.count || ''}</small>
      </button>
      {c.folders.length > 0 && <ul>{c.folders.map(f => <li key={f.id}>
        <button className="tl-side-item tl-side-sub" aria-current={current(f.id)} onClick={() => onOpenFolder(f.id)} {...drop(f.id, f.id)}
          onContextMenu={e => show(e, `${f.name} actions`, [
            { label: 'Rename folder', onSelect: () => onFolderAction({ kind: 'rename', folderId: f.id }) }, 'separator',
            { label: 'Delete folder…', onSelect: () => onFolderAction({ kind: 'delete', folderId: f.id }) },
          ])}>
          <Icon icon={Folder01Icon} size={15} /><span className="tl-side-name">{f.name}</span><small aria-hidden>{f.count || ''}</small>
        </button></li>)}</ul>}
    </li>)}</ul> : <p className="tl-side-empty">Add a course for each class. Folders inside a course hold units or exams.</p>}
    <div className="tl-side-foot">
      {preparing > 0 && <p className="tl-side-status">Reading {preparing} {preparing === 1 ? 'file' : 'files'}…</p>}
      <button className="tl-side-item" aria-current={current('settings')} onClick={onSettings}><Icon icon={Settings01Icon} size={16} />Settings</button>
    </div>
    {menu}
  </nav>;
}

/** Path to the current page plus its actions; the page's own name is its h1. */
export function Toolbar({ crumbs = [], children }: { crumbs?: { label: string; onClick: () => void }[]; children?: ReactNode }) {
  return <header className="tl-toolbar">
    <nav aria-label="Breadcrumb" className="tl-crumbs">{crumbs.map(c => <span key={c.label}><button onClick={c.onClick}>{c.label}</button><Icon icon={ArrowRight01Icon} size={13} /></span>)}</nav>
    <div className="tl-toolbar-actions">{children}</div>
  </header>;
}

/** New / rename / delete for courses and folders, as one modal sheet. */
export function FolderDialog({ action, name: current = '', isCourse, onCreate, onRename, onDelete, onClose }: {
  action: FolderAction; name?: string; isCourse: boolean;
  onCreate: (name: string, emoji: string) => Mutation; onRename: (name: string) => Mutation; onDelete: () => Mutation; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(action.kind === 'rename' ? current : '');
  const [emoji, setEmoji] = useState('📚');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { const d = dialog.current!; if (typeof d.showModal === 'function') { if (!d.open) d.showModal(); } else d.setAttribute('open', ''); }, []);
  const noun = isCourse ? 'course' : 'folder', Noun = isCourse ? 'Course' : 'Folder';
  const title = action.kind === 'create' ? `Create ${noun}` : action.kind === 'rename' ? `Rename ${noun}` : `Delete ${noun}`;
  const run = async (work: () => Mutation) => {
    setBusy(true); setError('');
    try { await work(); onClose(); } catch (e) { setError(plainError(e)); } finally { setBusy(false); }
  };
  return <dialog ref={dialog} className="tl-form tl-sheet" aria-label={title} onCancel={e => { e.preventDefault(); onClose(); }}>
    <h2>{title}</h2>
    {action.kind === 'delete' ? <><p>Delete “{current}”? {isCourse ? 'Its folders go too. Every PDF in it moves to Home.' : 'Its PDFs move up to the course.'} Videos stay with their PDFs.</p>
      {error && <p className="tl-error" role="alert">{error}</p>}
      <div className="tl-form-actions"><button className="tl-primary" disabled={busy} onClick={() => void run(onDelete)}>{title}</button><button className="tl-text-button" disabled={busy} onClick={onClose}>Cancel</button></div></>
      : <form onSubmit={e => { e.preventDefault(); if (name.trim()) void run(() => action.kind === 'create' ? onCreate(name.trim(), emoji.trim() || '📚') : onRename(name.trim())); }}>
        <label>{Noun} name<TextField autoFocus required maxLength={100} value={name} onChange={e => setName(e.target.value)} placeholder={isCourse ? 'e.g. STAT 350' : 'e.g. Exam 2'} /></label>
        {action.kind === 'create' && isCourse && <label className="tl-emoji-input">Emoji<TextField aria-label="Course emoji" maxLength={16} value={emoji} onChange={e => setEmoji(e.target.value)} /></label>}
        {error && <p className="tl-error" role="alert">{error}</p>}
        <div className="tl-form-actions"><button className="tl-primary" disabled={busy || !name.trim()}>{action.kind === 'create' ? title : 'Save name'}</button><button type="button" className="tl-text-button" disabled={busy} onClick={onClose}>Cancel</button></div>
      </form>}
  </dialog>;
}
