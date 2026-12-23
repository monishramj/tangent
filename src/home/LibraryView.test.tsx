import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import LibraryView, { type LibraryViewProps } from './LibraryView';
import { saveWatchProgress } from '../storage/watchProgress';
import type { VideoBundle } from '../storage/videos';
import { SOURCE_DRAG, Sidebar } from './Shell';

vi.mock('@/components/ShinyText', () => ({ default: ({ text }: { text: string }) => <span>{text}</span> }));
const props = (over: Partial<LibraryViewProps> = {}): LibraryViewProps => ({
  scope: { kind: 'course', id: 'stat', name: 'STAT 350' },
  folders: [{ id: 'unit1', name: 'Unit 1', count: 2 }],
  sources: [0, 1].map(i => ({ id: `${i}`, name: `Chapter ${i}.pdf`, pdfPath: `/${i}.pdf`, folderId: 'stat' })), videos: [],
  moveTargets: [{ id: null, name: 'Home (no course)' }, { id: 'stat', name: 'STAT 350' }, { id: 'unit1', name: 'Unit 1', indent: true }],
  onOpenFolder: vi.fn(), onOpenSource: vi.fn(), onOpenVideo: vi.fn(), onAddFiles: vi.fn(), onFolderAction: vi.fn(),
  onMoveSource: vi.fn(), onDeleteSource: vi.fn(), ...over,
});
beforeEach(() => localStorage.clear());
afterEach(cleanup);
const openSources = () => fireEvent.click(screen.getByRole('button', { name: 'Sources' }));
const row = (name: RegExp) => screen.getByRole('button', { name }).closest('li')!;

it('right-click opens one menu with move targets; picking one moves the file', () => {
  const p = props();
  render(<LibraryView {...p} />);
  openSources();
  fireEvent.contextMenu(row(/^Chapter 0\.pdf/), { clientX: 40, clientY: 50 });
  const menu = screen.getByRole('menu', { name: 'Chapter 0.pdf actions' });
  expect(within(menu).getByRole('menuitemradio', { name: 'STAT 350' }).getAttribute('aria-checked')).toBe('true');
  fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'Unit 1' }));
  expect(p.onMoveSource).toHaveBeenCalledWith('0', 'unit1');
  expect(screen.queryByRole('menu')).toBeNull();
});

it('Escape closes the menu and the … button opens the same menu', () => {
  render(<LibraryView {...props()} />);
  openSources();
  fireEvent.click(screen.getByRole('button', { name: 'Actions for Chapter 1.pdf' }));
  const menu = screen.getByRole('menu', { name: 'Chapter 1.pdf actions' });
  fireEvent.keyDown(menu, { key: 'Escape' });
  expect(screen.queryByRole('menu')).toBeNull();
});

it('arrow keys move through files; Delete asks before removing', () => {
  const p = props();
  render(<LibraryView {...p} />);
  openSources();
  const list = screen.getByRole('list', { name: 'Reading material' });
  const [first, second] = within(list).getAllByRole('button').filter(b => b.classList.contains('tl-file-open'));
  first.focus();
  fireEvent.keyDown(first, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(second);
  fireEvent.keyDown(second, { key: 'Home' });
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first, { key: 'End' });
  expect(document.activeElement).toBe(second);
  fireEvent.keyDown(second, { key: 'Delete' });
  expect(p.onDeleteSource).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('group', { name: 'Delete Chapter 1.pdf' })).getByRole('button', { name: 'Delete' }));
  expect(p.onDeleteSource).toHaveBeenCalledWith('1');
});

it('dragging a file onto a folder row moves it there; plain file drags are ignored', () => {
  const p = props();
  render(<LibraryView {...p} />);
  openSources();
  const data = new Map<string, string>();
  const dataTransfer = { setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? '', get types() { return [...data.keys()]; }, effectAllowed: '', dropEffect: '' };
  fireEvent.dragStart(row(/^Chapter 1\.pdf/), { dataTransfer });
  fireEvent.dragOver(row(/^Unit 1/), { dataTransfer });
  expect(row(/^Unit 1/).hasAttribute('data-drop-over')).toBe(true);
  fireEvent.drop(row(/^Unit 1/), { dataTransfer });
  expect(p.onMoveSource).toHaveBeenCalledWith('1', 'unit1');
  fireEvent.drop(row(/^Unit 1/), { dataTransfer: { types: ['Files'], getData: () => '' } });
  expect(p.onMoveSource).toHaveBeenCalledOnce();
  expect(data.has(SOURCE_DRAG)).toBe(true);
});

it('a folder page links back to its course and offers folder actions', () => {
  const p = props({ scope: { kind: 'folder', id: 'unit1', name: 'Unit 1', course: { id: 'stat', name: 'STAT 350' } }, folders: [] });
  render(<LibraryView {...p} />);
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('button', { name: 'STAT 350' }));
  expect(p.onOpenFolder).toHaveBeenCalledWith('stat');
  fireEvent.click(screen.getByRole('button', { name: 'Folder actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Rename folder' }));
  expect(p.onFolderAction).toHaveBeenCalledWith({ kind: 'rename', folderId: 'unit1' });
  expect(screen.queryByRole('button', { name: 'New folder' })).toBeNull(); // one level of folders only
});

it('Escape from a right-click menu returns focus to the row', () => {
  render(<LibraryView {...props()} />);
  openSources();
  const open = screen.getByRole('button', { name: /^Chapter 0\.pdf/ });
  open.focus();
  fireEvent.contextMenu(open.closest('li')!, { clientX: 0, clientY: 0 });
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  expect(document.activeElement).toBe(open);
});

it('arrow keys inside a sidebar menu stay in the menu', () => {
  const onFolderAction = vi.fn();
  render(<Sidebar courses={[{ id: 'stat', name: 'STAT 350', emoji: '', count: 0, folders: [] }]} active="home" onHome={vi.fn()} onOpenFolder={vi.fn()} onSettings={vi.fn()} onFolderAction={onFolderAction} onDropSource={vi.fn()} />);
  fireEvent.contextMenu(screen.getByRole('button', { name: /STAT 350/ }), { clientX: 10, clientY: 10 });
  const menu = screen.getByRole('menu');
  expect(document.activeElement?.textContent).toBe('New folder');
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
  expect(menu.contains(document.activeElement)).toBe(true);
  fireEvent.click(document.activeElement!);
  expect(onFolderAction).toHaveBeenCalledWith({ kind: 'rename', folderId: 'stat' });
});

const video = (id: string, title: string, pdfPath: string, sectionId = id): VideoBundle =>
  ({ id, title, createdAt: 1, complete: true, scenes: [], source: { pdfPath, sectionId, sectionTitle: title } });

it('filters all videos by course and search, with part-watched videos above the grid', () => {
  const lectures = [video('a', 'Heap basics', '/0.pdf'), video('b', 'Graph basics', '/1.pdf'), video('c', 'Graph review', '/0.pdf'), video('d', 'Loose video', '/2.pdf')];
  const courses = [{ id: 'stat', name: 'Statistics', count: 1 }, { id: 'cs', name: 'Algorithms', count: 1 }];
  const p = props({ scope: { kind: 'home' }, folders: [], courses, videos: lectures, appearances: new Map([
    ['/0.pdf', { course: courses[0] }], ['/1.pdf', { course: courses[1] }],
  ]) });
  saveWatchProgress('a', 10, 60, true);
  render(<LibraryView {...p} />);
  expect(within(screen.getByRole('list', { name: 'Continue watching' })).getByText('Heap basics')).toBeTruthy();
  const grid = () => within(screen.getByRole('list', { name: 'All videos' }));
  expect(grid().getAllByRole('listitem')).toHaveLength(4);
  fireEvent.click(screen.getByRole('button', { name: 'Statistics' }));
  expect(grid().getAllByRole('listitem')).toHaveLength(2);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: ' GRAPH ' } });
  expect(grid().getByText('Graph review')).toBeTruthy();
  expect(grid().queryByText('Graph basics')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'All' }));
  expect(grid().getAllByRole('listitem')).toHaveLength(2);
});

it('shows outline order, made and watched counts, and actions for each state', () => {
  const videos = [video('third', 'Third video', '/0.pdf'), video('first', 'First video', '/0.pdf'), video('second', 'Second video', '/0.pdf'), video('extra', 'Extra video', '/1.pdf')];
  saveWatchProgress('first', 59, 60, true);
  saveWatchProgress('second', 22, 60, true);
  const p = props({ videos, onChooseSections: vi.fn() });
  p.courseSources = [{ ...p.sources[0], sections: ['first', 'second', 'third', 'fourth'].map(id => ({ id, title: id, level: 1, anchors: [] })) }, p.sources[1]];
  render(<LibraryView {...p} />);
  expect(screen.getByText('3 of 4 sections made · 1 watched')).toBeTruthy();
  const rows = within(screen.getByRole('list', { name: 'Sections in Chapter 0.pdf' }));
  expect(rows.getAllByRole('button').map(b => b.textContent)).toEqual(['Watched', 'Resume', 'Play', 'Make']);
  expect(rows.getAllByRole('progressbar', { name: 'Watch progress' })).toHaveLength(2);
  fireEvent.click(rows.getByRole('button', { name: 'Resume second' }));
  expect(p.onOpenVideo).toHaveBeenCalledWith(videos[2]);
  fireEvent.click(rows.getByRole('button', { name: 'Make fourth' }));
  fireEvent.click(screen.getByRole('button', { name: 'Choose sections for Chapter 1.pdf' }));
  expect(p.onChooseSections).toHaveBeenNthCalledWith(1, '0', 'fourth');
  expect(p.onChooseSections).toHaveBeenNthCalledWith(2, '1');
  expect(screen.getByText('Extra video')).toBeTruthy();
  openSources();
  fireEvent.click(within(screen.getByRole('list', { name: 'Folders' })).getByRole('button', { name: /Unit 1/ }));
  expect(p.onOpenFolder).toHaveBeenCalledWith('unit1');
});
