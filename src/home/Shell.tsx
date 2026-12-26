import ChalkPlaceholder from "@/components/ChalkPlaceholder";
import { useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from 'react';
import Icon from '@/components/Icon';
import TextField from '@/components/ui/TextField';
import { arrowFocus, useContextMenu, type MenuItem } from '@/components/ui/ContextMenu';
import { plainError } from '../plainError';
import logo from '../../assets/tangent-icon.png';
import type { Job } from '../pipeline/jobs';
import { colorStyle, COURSE_COLORS, courseColors, nextColor, type CourseColor } from '../storage/courseColors';
import { jobLabel } from './VideoList';
import FirstSteps from '@/tour/FirstSteps';
import type { Step } from '@/tour/state';
import type { CourseEdit } from './courseControls';
import { CourseDrawing, courseDrawing, drawingLabel, drawings, Stickman, type Drawing } from './drawings';

/** dataTransfer type for a PDF row dragged onto a course or folder. */
export const SOURCE_DRAG = 'application/x-tangent-source';
export const isSourceDrag = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes(SOURCE_DRAG);

/** `emoji` holds the chosen drawing; courses made before drawings still have an emoji there. */
export type CourseNode = { id: string; name: string; emoji: string; color?: string; pinned?: boolean; hidden?: boolean; folders: { id: string; name: string }[] };
/** The book being read right now, for the stickman in the sidebar. */
export type ReadingNow = { name: string; label: string; onOpen: () => void };
/** What the user can do with a video that is being made, waiting or paused. */
export type JobAction = 'open' | 'stop' | 'resume' | 'startAgain' | 'remove';
export type FolderAction = { kind: 'create'; parentId: string | null } | { kind: 'edit' | 'rename' | 'delete'; folderId: string } | { kind: 'pin' | 'hide'; folderId: string; on: boolean };
/** What can be done with a course, wherever it is shown. */
export const courseMenu = (c: { id: string; pinned?: boolean; hidden?: boolean }, act: (action: FolderAction) => void): MenuItem[] => [
  { label: 'Edit course', onSelect: () => act({ kind: 'edit', folderId: c.id }) },
  { label: 'New folder', onSelect: () => act({ kind: 'create', parentId: c.id }) },
  { label: c.pinned ? 'Unpin' : 'Pin to the top', onSelect: () => act({ kind: 'pin', folderId: c.id, on: !c.pinned }) },
  { label: c.hidden ? 'Show again' : 'Hide', onSelect: () => act({ kind: 'hide', folderId: c.id, on: !c.hidden }) }, 'separator',
  { label: 'Delete course…', danger: true, onSelect: () => act({ kind: 'delete', folderId: c.id }) },
];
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

export function Sidebar({ courses, active, reading, jobs = [], loading, onJob = () => {}, onHome, onOpenFolder, onSettings, onFolderAction, onDropSource, onStep }: {
  courses: CourseNode[]; active: string; reading?: ReadingNow; jobs?: Job[]; loading?: boolean; onJob?: (action: JobAction, id: string) => void;
  onHome: () => void; onOpenFolder: (id: string) => void; onSettings: () => void;
  onFolderAction: (action: FolderAction) => void; onDropSource: (sourceId: string, folderId: string | null) => Mutation; /** One of the first steps was clicked. */ onStep?: (step: Step) => void;
}) {
  const { show, menu } = useContextMenu();
  const drop = useSourceDrop(onDropSource);
  const current = (key: string) => active === key ? 'page' as const : undefined;
  const making = jobs.find(j => j.state === 'making');
  const [open, setOpen] = useState(false);
  const holds = (c: CourseNode) => active === c.id || c.folders.some(f => f.id === active);
  const pinned = courses.filter(c => c.pinned && !c.hidden), plain = courses.filter(c => !c.pinned && !c.hidden), hidden = courses.filter(c => c.hidden);
  const showHidden = open || hidden.some(holds);
  const course = (c: CourseNode) => ({ style: colorStyle(c.color), 'aria-current': current(c.id), onClick: () => onOpenFolder(c.id), ...drop(c.id, c.id),
    onContextMenu: (e: React.MouseEvent) => show(e, `${c.name} actions`, courseMenu(c, onFolderAction)) });
  const folders = (c: CourseNode) => c.folders.length > 0 && <ul>{c.folders.map(f => <li key={f.id}>
    <button className="tl-side-item tl-side-sub" aria-current={current(f.id)} onClick={() => onOpenFolder(f.id)} {...drop(f.id, f.id)}
      onContextMenu={e => show(e, `${f.name} actions`, [
        { label: 'Rename folder', onSelect: () => onFolderAction({ kind: 'rename', folderId: f.id }) }, 'separator',
        { label: 'Delete folder…', danger: true, onSelect: () => onFolderAction({ kind: 'delete', folderId: f.id }) },
      ])}>
      <span className="tl-side-name">{f.name}</span>
    </button></li>)}</ul>;
  const list = (some: CourseNode[]) => <ul className="tl-side-tree">{some.map(c => <li key={c.id}>
    <button className="tl-side-item" {...course(c)}><CourseDrawing drawing={courseDrawing(c.name, c.emoji)} /><span className="tl-side-name">{c.name}</span></button>
    {folders(c)}</li>)}</ul>;
  const openPin = pinned.find(holds);
  return <nav className="tl-sidebar" aria-label="Library" onKeyDown={e => arrowFocus(e, '.tl-side-item, .tl-pin')}>
    <div className="tl-side-brand"><img src={logo} alt="" />tangent</div>
    <button className="tl-side-item" aria-current={current('home')} onClick={onHome} {...drop('home', null)}><Icon icon="home" size={19} /><span className="tl-side-name">Home</span></button>
    {pinned.length > 0 && <ul className="tl-pins" aria-label="Pinned courses">{pinned.map(c => <li key={c.id}>
      <button className="tl-pin tl-tint" title={c.name} {...course(c)}><CourseDrawing drawing={courseDrawing(c.name, c.emoji)} size={20} stroke={3} /><span>{c.name}</span></button></li>)}</ul>}
    {openPin && folders(openPin)}
    <div className="tl-side-label"><h2>Courses</h2><button className="tl-side-add" aria-label="New course" title="New course" onClick={() => onFolderAction({ kind: 'create', parentId: null })}><Icon icon="plus" size={18} /></button></div>
    {plain.length ? list(plain) : loading ? <ChalkPlaceholder label="Loading courses" shape="row" count={3} className="tl-side-placeholder" /> : !courses.length && <p className="tl-side-empty">No courses yet. Add one for each class.</p>}
    {hidden.length > 0 && <><button className="tl-side-item tl-side-hidden" aria-label={`Hidden courses, ${hidden.length}`} aria-expanded={showHidden} onClick={() => setOpen(!showHidden)}><Icon icon="down" size={17} /><span className="tl-side-name">Hidden</span><span>{hidden.length}</span></button>
      {showHidden && list(hidden)}</>}
    <div className="tl-side-foot">
      {onStep && !loading && <FirstSteps onStep={onStep} />}
      {jobs.length > 0 && <ul className="tl-side-jobs" aria-label="Videos being made">{[...(making ? [making] : []), ...jobs.filter(j => j !== making)].map(j => <li key={j.id}>
        <button className="tl-side-reading" onClick={() => onJob('open', j.id)}>{j === making && <Stickman height={44} view="load" />}<span><b>{j.title}</b>{j.state === 'paused' && j.reason || jobLabel(j)}</span></button>
        <span className="tl-side-job-actions">
          {j.state === 'making' && <button aria-label={`Stop making ${j.title}`} onClick={() => onJob('stop', j.id)}>Stop</button>}
          {j.state === 'paused' && <button aria-label={`${j.lost ? 'Start again with' : 'Continue'} ${j.title}`} onClick={() => onJob(j.lost ? 'startAgain' : 'resume', j.id)}>{j.lost ? 'Start again' : 'Continue'}</button>}
          {j.state !== 'making' && <button aria-label={`Remove ${j.title}`} onClick={() => onJob('remove', j.id)}>Remove</button>}
        </span></li>)}</ul>}
      {reading && <button className="tl-side-reading" onClick={reading.onOpen}>{!making && <Stickman height={44} view="load" />}<span><b>Reading {reading.name}</b>{reading.label}</span></button>}
      <button className="tl-side-item" aria-current={current('settings')} onClick={onSettings}><Icon icon="settings" size={19} /><span className="tl-side-name">Settings</span></button>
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

/** A course's drawing and colour: a button that opens one small panel with both. */
function LookPicker({ drawing, color, onDrawing, onColor }: { drawing: Drawing; color: CourseColor; onDrawing: (d: Drawing) => void; onColor: (c: CourseColor) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    root.current!.querySelector<HTMLElement>('.tl-look-colors :checked')?.focus({ preventScroll: true }); // colours first, Tab goes on to the drawings
    root.current!.querySelector('.tl-look-drawings :checked')?.parentElement!.scrollIntoView?.({ block: 'nearest' });
    const away = (e: Event) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    // Escape closes this panel, not the sheet around it.
    const sheet = root.current!.closest('dialog'), stop = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); setOpen(false); button.current?.focus(); };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); stop(e); }
      // Tabbing past the end closes it too. Not on blur: a Mac doesn't focus a clicked radio, so a click would look like leaving.
      if (e.key === 'Tab') setTimeout(() => { if (!root.current?.contains(document.activeElement)) setOpen(false); });
    };
    document.addEventListener('pointerdown', away, true); document.addEventListener('keydown', escape, true); sheet?.addEventListener('cancel', stop, true);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', escape, true); sheet?.removeEventListener('cancel', stop, true); };
  }, [open]);
  return <div ref={root} className="tl-look" style={colorStyle(color)}>
    <button ref={button} type="button" className="tl-look-button tl-tint" aria-haspopup="dialog" aria-expanded={open} aria-label={`Icon and colour: ${drawingLabel(drawing)}, ${COURSE_COLORS[color][0]}`} title="Icon and colour" onClick={() => setOpen(!open)}><CourseDrawing drawing={drawing} size={23} stroke={2.5} /></button>
    {open && <div className="tl-look-panel" role="dialog" aria-label="Icon and colour">
      <div className="tl-look-colors" role="radiogroup" aria-label="Colour">{courseColors.map(c => <label key={c} title={COURSE_COLORS[c][0]} style={colorStyle(c)}>
        <input type="radio" name="course-color" aria-label={COURSE_COLORS[c][0]} checked={color === c} onChange={() => onColor(c)} /></label>)}</div>
      <div className="tl-look-drawings" role="radiogroup" aria-label="Icon">{drawings.map(d => <label key={d} title={drawingLabel(d)}>
        <input type="radio" name="course-drawing" aria-label={drawingLabel(d)} checked={drawing === d} onChange={() => onDrawing(d)} /><CourseDrawing drawing={d} size={24} stroke={2.4} /></label>)}</div>
    </div>}
  </div>;
}

/** New, edit, rename and delete for courses and folders, as one modal sheet. */
export function FolderDialog({ action, folder, isCourse, colors = [], onCreate, onEdit, onDelete, onClose }: {
  action: Extract<FolderAction, { kind: 'create' | 'edit' | 'rename' | 'delete' }>; folder?: { name: string; emoji: string; color?: CourseColor; pinned?: boolean; hidden?: boolean }; isCourse: boolean; /** Colours in use, so a new course gets another one. */ colors?: (CourseColor | undefined)[];
  onCreate: (name: string, emoji: string, color?: CourseColor) => Mutation; onEdit: (edit: CourseEdit & { name: string }) => Mutation; onDelete: () => Mutation; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null), nameId = useId();
  const create = action.kind === 'create', edit = action.kind === 'edit', current = folder?.name ?? '';
  const [name, setName] = useState(create ? '' : current);
  const [picked, setPicked] = useState<Drawing | null>(edit ? courseDrawing(current, folder?.emoji) : null); // null follows the name
  const [color, setColor] = useState(folder?.color ?? nextColor(colors));
  const [pinned, setPinned] = useState(!!folder?.pinned), [hidden, setHidden] = useState(!!folder?.hidden);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { const d = dialog.current!; if (typeof d.showModal === 'function') { if (!d.open) d.showModal(); } else d.setAttribute('open', ''); document.getElementById(nameId)?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const noun = isCourse ? 'course' : 'folder', Noun = isCourse ? 'Course' : 'Folder';
  const title = `${{ create: 'Create', edit: 'Edit', rename: 'Rename', delete: 'Delete' }[action.kind]} ${noun}`;
  const drawing = picked ?? courseDrawing(name);
  const run = async (work: () => Mutation) => {
    setBusy(true); setError('');
    try { await work(); onClose(); } catch (e) { setError(plainError(e)); } finally { setBusy(false); }
  };
  return <dialog ref={dialog} className="tl-form tl-sheet" aria-label={title} onCancel={e => { e.preventDefault(); onClose(); }}>
    <h2>{title}</h2>
    {action.kind === 'delete' ? <><p>Delete “{current}”? {isCourse ? 'Its folders go too. Every PDF in it moves to Home.' : 'Its PDFs move up to the course.'} Videos stay with their PDFs.</p>
      {error && <p className="tl-error" role="alert">{error}</p>}
      <div className="tl-form-actions"><button className="tl-primary" disabled={busy} onClick={() => void run(onDelete)}>{title}</button><button className="tl-text-button" disabled={busy} onClick={onClose}>Cancel</button></div></>
      : <form onSubmit={e => { e.preventDefault(); if (name.trim()) void run(() => create ? onCreate(name.trim(), drawing, isCourse ? color : undefined) : onEdit({ name: name.trim(), ...(edit && { emoji: drawing, color, pinned, hidden }) })); }}>
        <div><label htmlFor={nameId}>{Noun} name</label><div className="tl-name">
          {(create || edit) && isCourse && <LookPicker drawing={drawing} color={color} onDrawing={setPicked} onColor={setColor} />}
          <TextField id={nameId} autoFocus required maxLength={100} value={name} onChange={e => setName(e.target.value)} placeholder={isCourse ? 'e.g. Statistics' : 'e.g. Exam 2'} /></div></div>
        {edit && <div>
          <label className="tl-setting-row"><span>Pin to the top</span><input type="checkbox" role="switch" className="tl-switch" checked={pinned} onChange={e => setPinned(e.target.checked)} /></label>
          <label className="tl-setting-row"><span>Hide this course<small>It moves to “Hidden” in the sidebar. Nothing is deleted.</small></span><input type="checkbox" role="switch" aria-label="Hide this course" className="tl-switch" checked={hidden} onChange={e => setHidden(e.target.checked)} /></label></div>}
        {error && <p className="tl-error" role="alert">{error}</p>}
        <div className="tl-form-actions"><button className="tl-primary" disabled={busy || !name.trim()}>{create ? title : 'Save'}</button><button type="button" className="tl-text-button" disabled={busy} onClick={onClose}>Cancel</button></div>
      </form>}
  </dialog>;
}
