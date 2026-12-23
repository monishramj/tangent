import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import LibraryView, { type LibraryViewProps } from './LibraryView';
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
afterEach(cleanup);
const row = (name: RegExp) => screen.getByRole('button', { name }).closest('li')!;

it('right-click opens one menu with move targets; picking one moves the file', () => {
  const p = props();
  render(<LibraryView {...p} />);
  fireEvent.contextMenu(row(/^Chapter 0\.pdf/), { clientX: 40, clientY: 50 });
  const menu = screen.getByRole('menu', { name: 'Chapter 0.pdf actions' });
  expect(within(menu).getByRole('menuitemradio', { name: 'STAT 350' }).getAttribute('aria-checked')).toBe('true');
  fireEvent.click(within(menu).getByRole('menuitemradio', { name: 'Unit 1' }));
  expect(p.onMoveSource).toHaveBeenCalledWith('0', 'unit1');
  expect(screen.queryByRole('menu')).toBeNull();
});

it('Escape closes the menu and the … button opens the same menu', () => {
  render(<LibraryView {...props()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Actions for Chapter 1.pdf' }));
  const menu = screen.getByRole('menu', { name: 'Chapter 1.pdf actions' });
  fireEvent.keyDown(menu, { key: 'Escape' });
  expect(screen.queryByRole('menu')).toBeNull();
});

it('arrow keys move through files; Delete asks before removing', () => {
  const p = props();
  render(<LibraryView {...p} />);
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

it('videos come first, one row at a time; folders are a shelf you can open', () => {
  const videos = Array.from({ length: 6 }, (_, i) => ({ id: `v${i}`, title: `Video ${i}`, createdAt: i, complete: true, scenes: [], source: { pdfPath: '/0.pdf', sectionId: 's', sectionTitle: 'S' } }));
  const p = props({ videos });
  render(<LibraryView {...p} />);
  const headings = screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent);
  expect(headings).toEqual(['Videos', 'Folders', 'Files']);
  expect(within(screen.getByRole('list', { name: 'Videos in STAT 350' })).getAllByRole('listitem')).toHaveLength(4);
  fireEvent.click(screen.getByRole('button', { name: 'Show all 6' }));
  expect(within(screen.getByRole('list', { name: 'Videos in STAT 350' })).getAllByRole('listitem')).toHaveLength(6);
  fireEvent.click(within(screen.getByRole('list', { name: 'Folders' })).getByRole('button', { name: /Unit 1/ }));
  expect(p.onOpenFolder).toHaveBeenCalledWith('unit1');
});
