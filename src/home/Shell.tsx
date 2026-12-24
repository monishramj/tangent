import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Add01Icon, Home01Icon, PreferenceHorizontalIcon } from '@hugeicons/core-free-icons';
import Icon from '@/components/Icon';
import TextField from '@/components/ui/TextField';
import { arrowFocus, useContextMenu } from '@/components/ui/ContextMenu';
import { plainError } from '../plainError';
import logo from '../../assets/tangent-icon.png';
import type { Job } from '../pipeline/jobs';
import { jobLabel } from './VideoList';
import { CourseDrawing, courseDrawing, drawingLabel, drawings, Stickman, type Drawing } from './drawings';

/** dataTransfer type for a PDF row dragged onto a course or folder. */
export const SOURCE_DRAG = 'application/x-tangent-source';
export const isSourceDrag = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes(SOURCE_DRAG);

/** `emoji` holds the chosen drawing; courses made before drawings still have an emoji there. */
export type CourseNode = { id: string; name: string; emoji: string; folders: { id: string; name: string }[] };
/** The book being read right now, for the stickman in the sidebar. */
export type ReadingNow = { name: string; label: string; onOpen: () => void };
/** What the user can do with a video that is being made, waiting or paused. */
export type JobAction = 'open' | 'stop' | 'resume' | 'startAgain' | 'remove';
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

export function Sidebar({ courses, active, reading, jobs = [], loading, onJob = () => {}, onHome, onOpenFolder, onSettings, onFolderAction, onDropSource }: {
  courses: CourseNode[]; active: string; reading?: ReadingNow; jobs?: Job[]; loading?: boolean; onJob?: (action: JobAction, id: string) => void;
  onHome: () => void; onOpenFolder: (id: string) => void; onSettings: () => void;
  onFolderAction: (action: FolderAction) => void; onDropSource: (sourceId: string, folderId: string | null) => Mutation;
}) {
  const { show, menu } = useContextMenu();
  const drop = useSourceDrop(onDropSource);
  const current = (key: string) => active === key ? 'page' as const : undefined;
  const making = jobs.find(j => j.state === 'making');
  return <nav className="tl-sidebar" aria-label="Library" onKeyDown={e => arrowFocus(e, '.tl-side-item')}>
    <div className="tl-side-brand"><img src={logo} alt="" />tangent</div>
    <button className="tl-side-item" aria-current={current('home')} onClick={onHome} {...drop('home', null)}><Icon icon={Home01Icon} size={19} /><span className="tl-side-name">Home</span></button>
    <div className="tl-side-label"><h2>Courses</h2><button className="tl-side-add" aria-label="New course" title="New course" onClick={() => onFolderAction({ kind: 'create', parentId: null })}><Icon icon={Add01Icon} size={18} /></button></div>
    {courses.length ? <ul className="tl-side-tree">{courses.map(c => <li key={c.id}>
      <button className="tl-side-item" aria-current={current(c.id)} onClick={() => onOpenFolder(c.id)} {...drop(c.id, c.id)}
        onContextMenu={e => show(e, `${c.name} actions`, [
          { label: 'New folder', onSelect: () => onFolderAction({ kind: 'create', parentId: c.id }) },
          { label: 'Rename course', onSelect: () => onFolderAction({ kind: 'rename', folderId: c.id }) }, 'separator',
          { label: 'Delete course…', danger: true, onSelect: () => onFolderAction({ kind: 'delete', folderId: c.id }) },
        ])}>
        <CourseDrawing drawing={courseDrawing(c.name, c.emoji)} /><span className="tl-side-name">{c.name}</span>
      </button>
      {c.folders.length > 0 && <ul>{c.folders.map(f => <li key={f.id}>
        <button className="tl-side-item tl-side-sub" aria-current={current(f.id)} onClick={() => onOpenFolder(f.id)} {...drop(f.id, f.id)}
          onContextMenu={e => show(e, `${f.name} actions`, [
            { label: 'Rename folder', onSelect: () => onFolderAction({ kind: 'rename', folderId: f.id }) }, 'separator',
            { label: 'Delete folder…', danger: true, onSelect: () => onFolderAction({ kind: 'delete', folderId: f.id }) },
          ])}>
          <span className="tl-side-name">{f.name}</span>
        </button></li>)}</ul>}
    </li>)}</ul> : !loading && <p className="tl-side-empty">No courses yet. Add one for each class.</p>}
    <div className="tl-side-foot">
      {jobs.length > 0 && <ul className="tl-side-jobs" aria-label="Videos being made">{[...(making ? [making] : []), ...jobs.filter(j => j !== making)].map(j => <li key={j.id}>
        <button className="tl-side-reading" onClick={() => onJob('open', j.id)}>{j === making && <Stickman height={44} view="load" />}<span><b>{j.title}</b>{j.state === 'paused' && j.reason || jobLabel(j)}</span></button>
        <span className="tl-side-job-actions">
          {j.state === 'making' && <button aria-label={`Stop making ${j.title}`} onClick={() => onJob('stop', j.id)}>Stop</button>}
          {j.state === 'paused' && <button aria-label={`${j.lost ? 'Start again with' : 'Continue'} ${j.title}`} onClick={() => onJob(j.lost ? 'startAgain' : 'resume', j.id)}>{j.lost ? 'Start again' : 'Continue'}</button>}
          {j.state !== 'making' && <button aria-label={`Remove ${j.title}`} onClick={() => onJob('remove', j.id)}>Remove</button>}
        </span></li>)}</ul>}
      {reading && <button className="tl-side-reading" onClick={reading.onOpen}>{!making && <Stickman height={44} view="load" />}<span><b>Reading {reading.name}</b>{reading.label}</span></button>}
      <button className="tl-side-item" aria-current={current('settings')} onClick={onSettings}><Icon icon={PreferenceHorizontalIcon} size={19} /><span className="tl-side-name">Settings</span></button>
    </div>
    {menu}
  </nav>;
}

/** A page's title, where it lives, and its actions. */
export function PageHead({ icon, crumbs = [], title, meta, children }: { icon?: ReactNode; crumbs?: { label: string; onClick: () => void }[]; title: string; meta?: ReactNode; children?: ReactNode }) {
  return <header className="tl-head">{icon}<div>
    {crumbs.length > 0 && <nav aria-label="Breadcrumb" className="tl-crumbs">{crumbs.map((c, i) => <span key={c.label}>{i > 0 && ' / '}<button onClick={c.onClick}>{c.label}</button></span>)}</nav>}
    <h1>{title}</h1>{meta && <p>{meta}</p>}</div>{children}</header>;
}

/** New / rename / delete for courses and folders, as one modal sheet. */
export function FolderDialog({ action, name: current = '', isCourse, onCreate, onRename, onDelete, onClose }: {
  action: FolderAction; name?: string; isCourse: boolean;
  onCreate: (name: string, emoji: string) => Mutation; onRename: (name: string) => Mutation; onDelete: () => Mutation; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(action.kind === 'rename' ? current : '');
  const [drawing, setDrawing] = useState<Drawing | null>(null); // null follows the name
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
      : <form onSubmit={e => { e.preventDefault(); if (name.trim()) void run(() => action.kind === 'create' ? onCreate(name.trim(), drawing ?? courseDrawing(name)) : onRename(name.trim())); }}>
        <label>{Noun} name<TextField autoFocus required maxLength={100} value={name} onChange={e => setName(e.target.value)} placeholder={isCourse ? 'e.g. STAT 350' : 'e.g. Exam 2'} /></label>
        {action.kind === 'create' && isCourse && <fieldset className="tl-draw-pick"><legend>Drawing</legend>{drawings.map(d => <label key={d} title={drawingLabel(d)}>
          <input type="radio" name="course-drawing" aria-label={drawingLabel(d)} checked={(drawing ?? courseDrawing(name)) === d} onChange={() => setDrawing(d)} /><CourseDrawing drawing={d} size={24} stroke={2.4} /></label>)}</fieldset>}
        {error && <p className="tl-error" role="alert">{error}</p>}
        <div className="tl-form-actions"><button className="tl-primary" disabled={busy || !name.trim()}>{action.kind === 'create' ? title : 'Save name'}</button><button type="button" className="tl-text-button" disabled={busy} onClick={onClose}>Cancel</button></div>
      </form>}
  </dialog>;
}
