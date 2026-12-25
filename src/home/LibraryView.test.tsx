import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import LibraryView, { type LibraryViewProps } from './LibraryView';
import { saveWatchProgress } from '../storage/watchProgress';
import type { VideoBundle } from '../storage/videos';
import { SOURCE_DRAG, Sidebar } from './Shell';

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

it('holds a place on the course map until the sections are available', () => {
  const p = props();
  const file = p.sources[0];
  const view = render(<LibraryView {...p} studySources={[file]} sectionsLoading />);
  expect(screen.getByRole('status', { name: 'Loading sections' })).toBeTruthy();
  view.rerender(<LibraryView {...p} studySources={[{ ...file, sections: [
    { id: 'one', title: 'One', level: 1, anchors: [{ page: 1 }] },
  ] }]} />);
  expect(screen.queryByRole('status', { name: 'Loading sections' })).toBeNull();
  expect(screen.getByText('One')).toBeTruthy();
});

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
  render(<Sidebar courses={[{ id: 'stat', name: 'STAT 350', emoji: '', folders: [] }]} active="home" onHome={vi.fn()} onOpenFolder={vi.fn()} onSettings={vi.fn()} onFolderAction={onFolderAction} onDropSource={vi.fn()} />);
  fireEvent.contextMenu(screen.getByRole('button', { name: /STAT 350/ }), { clientX: 10, clientY: 10 });
  const menu = screen.getByRole('menu');
  expect(document.activeElement?.textContent).toBe('Edit course');
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
  expect(menu.contains(document.activeElement)).toBe(true);
  fireEvent.click(document.activeElement!);
  expect(onFolderAction).toHaveBeenCalledWith({ kind: 'create', parentId: 'stat' });
});

const video = (id: string, title: string, pdfPath: string, sectionId = id): VideoBundle =>
  ({ id, title, createdAt: 1, complete: true, scenes: [], source: { pdfPath, sectionId, sectionTitle: title } });

it('Home: resume card, watched filters, and search over videos, courses and sections without a video', () => {
  const lectures = [video('a', 'Heap basics', '/0.pdf'), video('b', 'Graph basics', '/1.pdf'), video('c', 'Graph review', '/0.pdf'), video('d', 'Loose video', '/2.pdf')];
  const p = props({ scope: { kind: 'home' }, folders: [], videos: lectures, onChooseSections: vi.fn(), appearances: new Map([
    ['/0.pdf', { course: { id: 'stat', name: 'Statistics' } }], ['/1.pdf', { course: { id: 'cs', name: 'Algorithms' } }],
  ]) });
  p.studySources = [{ ...p.sources[0], sections: [{ id: 'a', title: '1 Heap basics', level: 1, anchors: [] }, { id: 'z', title: '2 Graph search', level: 1, anchors: [] }] }];
  saveWatchProgress('a', 10, 60, true);
  saveWatchProgress('d', 60, 60, true);
  render(<LibraryView {...p} />);
  fireEvent.click(within(screen.getByRole('region', { name: 'Continue watching' })).getByRole('button', { name: 'Resume Heap basics' }));
  expect(p.onOpenVideo).toHaveBeenCalledWith(lectures[0]);
  const titles = () => within(screen.getByRole('list', { name: 'All videos' })).getAllByRole('listitem').map(li => li.querySelector('.tl-cover')!.textContent);
  expect(titles()).toHaveLength(4);
  fireEvent.click(screen.getByRole('button', { name: 'Watched' }));
  expect(titles()).toEqual(['Loose video']);
  fireEvent.click(screen.getByRole('button', { name: 'Not watched' }));
  expect(titles()).toEqual(['Heap basics', 'Graph basics', 'Graph review']);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: ' GRAPH ' } });
  expect(titles()).toEqual(['Graph basics', 'Graph review']);
  fireEvent.click(within(screen.getByRole('list', { name: 'Sections without a video' })).getByRole('button', { name: /Graph search/ }));
  expect(p.onChooseSections).toHaveBeenCalledWith('0', 'z');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'statist' } });
  expect(titles()).toEqual(['Heap basics', 'Graph review']);
});

/** Two chapters: 1 has a watched, a started and an unmade section; 2 has none made. */
function course(over: Partial<LibraryViewProps> = {}) {
  const videos = [video('first', 'First video', '/0.pdf', '1.1'), video('second', 'Second video', '/0.pdf', '1.2')];
  saveWatchProgress('first', 60, 60, true);
  saveWatchProgress('second', 22, 60, true);
  const section = (id: string, title: string, level: number) => ({ id, title, level, anchors: [{ page: 1 }] });
  const make = { detail: 'standard' as const, onDetailChange: vi.fn(), sectionMarkdown: () => 'word '.repeat(900), onGenerate: vi.fn() };
  const p = props({ videos, make, ...over });
  p.studySources = [{ ...p.sources[0], sections: [section('1', '1 Limits', 1), section('1.1', '1.1 Idea', 2), section('1.2', '1.2 Laws', 2), section('1.3', '1.3 Continuity', 2),
    section('2', '2 Derivatives', 1), section('2.1', '2.1 Slope', 2), section('2.2', '2.2 Rules', 2)] }];
  return { ...p, make, videos };
}

it('course map: counts, the chapter in use open, and videos in book order', () => {
  const p = course();
  render(<LibraryView {...p} />);
  expect(screen.getByText('2 of 5 sections made, 1 watched')).toBeTruthy();
  const limits = within(screen.getByRole('region', { name: '1 Limits' }));
  expect([...limits.getAllByRole('listitem')].map(li => li.querySelector('.tl-cover, b')!.textContent)).toEqual(['First video', 'Second video', 'Continuity']);
  expect(limits.getByText('You are here').closest('li')!.textContent).toContain('Second video');
  expect(screen.getByRole('button', { name: /Derivatives 2 sections/ }).getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(limits.getByRole('button', { name: 'Second video' }));
  expect(p.onOpenVideo).toHaveBeenCalledWith(p.videos[1]);
});

it('a section inside a longer video shows as a small picture that opens the video at that part', () => {
  const p = course();
  const scene = (id: string) => ({ timeline: { totalSec: 60, events: [] }, passageIds: [[id]] });
  const long = { ...video('second', 'Second video', '/0.pdf', '1.2'), scenes: [scene('laws'), scene('cont')] } as unknown as VideoBundle;
  long.source = { ...long.source, sectionId: '1.2+1.3' };
  render(<LibraryView {...p} videos={[p.videos[0], long]} passageIds={(_, ids) => ids.flatMap(id => ({ '1.2': 'laws', '1.3': 'cont' })[id] ?? [])} />);
  const part = screen.getByRole('button', { name: /Continuity.*Part 2 of 2, from 1:00/ });
  fireEvent.click(part);
  expect(p.onOpenVideo).toHaveBeenCalledWith(long, expect.closeTo(60.6, 5));
});

it('parts keep their numbers when one section also has a video of its own', () => {
  const p = course();
  const long = video('long', 'Long video', '/0.pdf', '1.1+1.2+1.3'), own = { ...video('own', 'Own video', '/0.pdf', '1.1'), createdAt: 9 };
  render(<LibraryView {...p} videos={[long, own]} />);
  expect(screen.getByRole('button', { name: 'Own video' })).toBeTruthy();
  expect(screen.getByRole('button', { name: /Continuity.*Part 3 of 3/ })).toBeTruthy();
  expect(screen.getByText(/3 sections/, { selector: 'small *, small, span' })).toBeTruthy();
});

it('chapter strip: one bar per section with its state; a chapter opens from it', () => {
  render(<LibraryView {...course()} />);
  const strip = screen.getByRole('navigation', { name: 'Chapters' });
  expect([...strip.querySelectorAll('i')].map(i => i.dataset.s)).toEqual(['watched', 'started', undefined, undefined, undefined]);
  expect(within(strip).getByRole('button', { name: '1 Limits, 2 of 3 made' }).getAttribute('aria-current')).toBe('location');
  fireEvent.click(within(strip).getByRole('button', { name: '2 Derivatives, 2 sections' }));
  expect(screen.getByRole('checkbox', { name: /Slope/ })).toBeTruthy();
});

it('chapter strip: many chapters across files become one group per file, one bar per chapter', () => {
  const sections = Array.from({ length: 8 }, (_, c) => [
    { id: `${c}`, title: `${c + 1} Chapter`, level: 1, anchors: [] }, { id: `${c}.1`, title: 'One', level: 2, anchors: [] }]).flat();
  const files = ['STAT 350 - Sampling.pdf', 'notes.pdf'].map((name, i) => ({ id: `${i}`, name, pdfPath: `/${i}.pdf`, folderId: 'stat', sections }));
  render(<LibraryView {...props({ sources: files as LibraryViewProps['sources'], studySources: files as LibraryViewProps['studySources'] })} />);
  const strip = screen.getByRole('navigation', { name: 'Chapters' });
  expect(within(strip).getAllByRole('button').map(b => b.textContent)).toEqual(['Sampling', 'notes']);
  expect(strip.querySelectorAll('i')).toHaveLength(16);
});

it('picking on the trail: real checkboxes, a whole chapter goes in as one, and the bar makes the video', async () => {
  const p = course();
  render(<LibraryView {...p} />);
  expect(screen.queryByRole('region', { name: 'Picked sections' })).toBeNull();
  fireEvent.click(screen.getByRole('checkbox', { name: /Continuity/ }));
  fireEvent.click(within(screen.getByRole('region', { name: '2 Derivatives' })).getByRole('button', { name: 'Pick all 2' }));
  expect(screen.getByText('3 sections picked')).toBeTruthy();
  expect(screen.getByRole('navigation', { name: 'Chapters' }).querySelectorAll('[data-s=picked]')).toHaveLength(3);
  fireEvent.click(screen.getByRole('radio', { name: /^Detailed, about \d+ min$/ }));
  expect(p.make.onDetailChange).toHaveBeenCalledWith('detailed');
  fireEvent.click(screen.getByRole('button', { name: 'Make video' }));
  expect(p.make.onGenerate).toHaveBeenCalledWith([{ sourceId: '0', sectionIds: ['1.3', '2'] }], 'standard');
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Picked sections' })).toBeNull());
});

it('Clear drops the picks; folders open from Sources', () => {
  const p = course();
  render(<LibraryView {...p} />);
  fireEvent.click(screen.getByRole('checkbox', { name: /Continuity/ }));
  fireEvent.click(within(screen.getByRole('region', { name: 'Picked sections' })).getByRole('button', { name: 'Clear' }));
  expect((screen.getByRole('checkbox', { name: /Continuity/ }) as HTMLInputElement).checked).toBe(false);
  openSources();
  fireEvent.click(within(screen.getByRole('list', { name: 'Folders' })).getByRole('button', { name: /^Unit 1/ }));
  expect(p.onOpenFolder).toHaveBeenCalledWith('unit1');
});

it('Home shows recent courses as folders; one opens, takes a dropped file, and hides while searching', () => {
  const p = props({ scope: { kind: 'home' }, folders: [{ id: 'stat', name: 'STAT 350', count: 2 }, { id: 'bio', name: 'BIOL 110', count: 1 }], studySources: [{ id: '0', name: 'Chapter 0.pdf', pdfPath: '/0.pdf', folderId: 'stat' }] });
  render(<LibraryView {...p} />);
  const folders = within(screen.getByRole('list', { name: 'Recent courses' })).getAllByRole('button');
  expect(folders.map(f => f.textContent)).toEqual(['STAT 3502 files', 'BIOL 1101 file']);
  fireEvent.click(folders[1]);
  expect(p.onOpenFolder).toHaveBeenCalledWith('bio');
  fireEvent.drop(folders[0], { dataTransfer: { types: [SOURCE_DRAG], getData: () => '1' } });
  expect(p.onMoveSource).toHaveBeenCalledWith('1', 'stat');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'x' } });
  expect(screen.queryByRole('list', { name: 'Recent courses' })).toBeNull();
});
