import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Home from './Home';
import { listSections, pdfPage, pdfPreview } from './api';
import { open } from '@tauri-apps/plugin-dialog';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { invoke } from '@tauri-apps/api/core';
import { loadIr } from '../library';
import { memoryJsonStore, sourceFor } from '../storage/store';
import { fakeVideoStore, type VideoBundle } from '../storage/videos';
import { videoJobs } from '../pipeline/jobs';

vi.mock('./api', async orig => ({ ...(await orig<typeof import('./api')>()), listSections: vi.fn(), pdfPreview: vi.fn(), pdfPage: vi.fn() }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }));
vi.mock('@tauri-apps/api/webview', () => ({ getCurrentWebview: vi.fn() }));
vi.mock('../library', async orig => ({ ...(await orig<typeof import('../library')>()), loadIr: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(null) }));
globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof IntersectionObserver;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
window.matchMedia ??= ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
const ir = { sections: [] };
const flat = [{ id: 's1', title: 'Heaps', level: 1, anchors: [{ page: 3 }, { page: 5 }] }, { id: 's2', title: 'Heapify', level: 2, anchors: [{ page: 4 }] }];
const video = { id: 'v1', title: 'Saved heaps', createdAt: 5, complete: false, source: { pdfPath: '/book.pdf', sectionId: 's1', sectionTitle: 'Heaps' }, scenes: [{ durationSec: 75 }] } as VideoBundle;
const bundle = (pdfPath: string, id: string) => ({ ...video, id, source: { ...video.source, pdfPath } }) as VideoBundle;
const provider = { complete: vi.fn() };
beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear();
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  vi.mocked(loadIr).mockResolvedValue(ir);
  vi.mocked(listSections).mockResolvedValue(flat);
  vi.mocked(pdfPreview).mockResolvedValue({ pages: 8, thumbnailUrl: 'data:image/png;base64,abc' });
  provider.complete.mockResolvedValue('{"s1":"Heaps", "s2":"Heapify"}');
});
afterEach(() => { cleanup(); delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__; });
function setup(options: Partial<Parameters<typeof Home>[0]> = {}) {
  const store = memoryJsonStore(), onStart = vi.fn(), onOpenVideo = vi.fn();
  const result = render(<Home jsonStore={store} store={fakeVideoStore()} provider={provider} onStart={onStart} onOpenVideo={onOpenVideo} {...options} />);
  return { ...result, jsonStore: store, onStart, onOpenVideo };
}
async function upload(container: HTMLElement, path = '/book.pdf') {
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Opening your library' })).toBeNull());
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [{ name: 'book.pdf', path }] } });
  // The row moves from Uploads to Files once it is read; open it there.
  await screen.findByRole('button', { name: /^book.pdf/ });
  await waitFor(() => expect(screen.queryByRole('list', { name: 'Being read' })).toBeNull());
  if (!screen.queryByRole('list', { name: 'Reading material' })) fireEvent.click(screen.getByRole('button', { name: 'Sources' }));
  fireEvent.click(screen.getByRole('button', { name: /^book.pdf/ }));
  await screen.findByText('Heaps');
  await waitFor(() => expect(screen.queryByText('Tidying section titles…')).toBeNull());
}
it('has a dropzone, a first page that says how to start, and no demo', async () => {
  setup();
  expect(screen.getByTestId('dropzone')).toBeTruthy();
  expect(screen.getByRole('status', { name: 'Loading courses' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /demo/i })).toBeNull();
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Opening your library' })).toBeNull());
  expect(screen.queryByRole('status', { name: 'Loading courses' })).toBeNull();
  expect(screen.getByRole('heading', { name: 'Welcome to Tangent' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Choose files' })).toBeTruthy();
});
it('imports once into durable sources and displays sections without generating on click', async () => {
  const { container, jsonStore, onStart } = setup();
  await upload(container);
  expect(await screen.findByText('pp. 3-5')).toBeTruthy();
  fireEvent.click(screen.getByText('Heapify'));
  expect(screen.getByRole('treeitem', { name: /Heapify/ }).getAttribute('aria-selected')).toBe('true');
  expect(onStart).not.toHaveBeenCalled();
  expect(vi.mocked(loadIr)).toHaveBeenCalledWith('/book.pdf', expect.any(Function), jsonStore, expect.any(AbortSignal));
  expect((jsonStore.data.get('library') as { sources: unknown[] }).sources).toHaveLength(1);
});
it('picking a section deduplicates selected descendants and passes detail through onStart', async () => {
  const words = Array.from({ length: 2400 }, () => 'word').join(' ');
  const rich = { sections: [{ id: 's1', title: 'Heaps', level: 1, anchors: [], children: [{ id: 's2', title: 'Heapify', level: 2, anchors: [], children: [], markdown: words }], markdown: '' }] };
  vi.mocked(loadIr).mockResolvedValue(rich);
  const { container, onStart, jsonStore } = setup();
  await upload(container);
  fireEvent.click(screen.getByRole('treeitem', { name: /Heaps/ }));
  expect(screen.getByRole('treeitem', { name: /Heapify/ }).getAttribute('aria-selected')).toBe('true');
  expect(screen.getByRole('radio', { name: 'Standard, about 2 min' })).toBeTruthy();
  fireEvent.click(screen.getByRole('radio', { name: /^Complete/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Make video' }));
  expect(onStart).toHaveBeenCalledWith(['s1'], rich, { pdfPath: '/book.pdf', title: 'Heaps', detail: 'complete' });
  await waitFor(() => expect(jsonStore.data.get('video-detail')).toBe('complete'));
});
it('Select all and Clear change the selection without starting generation', async () => {
  const { container, onStart } = setup(); await upload(container);
  fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
  expect(screen.getAllByRole('treeitem').every(el => el.getAttribute('aria-selected') === 'true')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(screen.getAllByRole('treeitem').every(el => el.getAttribute('aria-selected') === 'false')).toBe(true);
  expect(screen.queryByRole('region', { name: 'Picked sections' })).toBeNull(); expect(onStart).not.toHaveBeenCalled();
});
it('drag selects a contiguous range and pointerup ends it', async () => {
  const { container } = setup(); await upload(container);
  const rows = container.querySelectorAll('.pk-row');
  fireEvent.pointerDown(rows[0], { button: 0, buttons: 1, pointerType: 'mouse' });
  fireEvent.pointerEnter(rows[1], { buttons: 1, pointerType: 'mouse' });
  expect(screen.getAllByRole('treeitem').every(el => el.getAttribute('aria-selected') === 'true')).toBe(true);
  fireEvent.pointerUp(window); fireEvent.pointerEnter(rows[0], { buttons: 1, pointerType: 'mouse' });
  expect(screen.getAllByRole('treeitem').every(el => el.getAttribute('aria-selected') === 'true')).toBe(true);
});
it('lists saved bundles only and opens the full saved bundle without generating', async () => {
  localStorage.setItem('tangent.recent', JSON.stringify([{ title: 'Ghost' }]));
  const { onOpenVideo, onStart } = setup({ store: fakeVideoStore([video]) });
  const list = await screen.findByRole('list', { name: 'All videos' });
  fireEvent.click(within(list).getByText('Saved heaps'));
  await waitFor(() => expect(onOpenVideo).toHaveBeenCalledWith(expect.objectContaining({ id: 'v1' }), undefined));
  expect(onStart).not.toHaveBeenCalled(); expect(screen.queryByText('Ghost')).toBeNull();
});
it('delete requires confirmation and removes the stored bundle', async () => {
  const store = fakeVideoStore([video]); setup({ store });
  const ask = async () => { fireEvent.click(await screen.findByRole('button', { name: 'Actions for Saved heaps' })); fireEvent.click(screen.getByRole('menuitem', { name: 'Delete video…' })); };
  await ask();
  fireEvent.click(screen.getByRole('button', { name: 'Keep' })); expect(store.bundles.size).toBe(1);
  await ask();
  fireEvent.click(screen.getByRole('button', { name: 'Delete video' }));
  await waitFor(() => expect(store.bundles.size).toBe(0));
});
it('creates a course and a folder inside it, imports there, renames and deletes without deleting the PDF', async () => {
  const { container, jsonStore } = setup();
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Opening your library' })).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'New course' }));
  fireEvent.change(screen.getByLabelText('Course name'), { target: { value: 'CS 251' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create course' }));
  await screen.findByRole('heading', { name: /CS 251/ });
  fireEvent.click(screen.getByRole('button', { name: 'Course actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'New folder' }));
  fireEvent.change(screen.getByLabelText('Folder name'), { target: { value: 'Exam 2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create folder' }));
  await screen.findByRole('heading', { name: 'Exam 2' });
  await upload(container);
  const library = jsonStore.data.get('library') as { sources: { folderId: string }[]; folders: { id: string; parentId?: string }[] };
  expect(library.folders[1].parentId).toBe(library.folders[0].id);
  expect(library.sources[0].folderId).toBe(library.folders[1].id);
  const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
  fireEvent.click(within(crumbs).getByRole('button', { name: 'Exam 2' }));
  await screen.findByRole('heading', { name: 'Exam 2' });
  fireEvent.click(screen.getByRole('button', { name: 'Folder actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Rename folder' }));
  fireEvent.change(screen.getByLabelText('Folder name'), { target: { value: 'Midterm' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('heading', { name: 'Midterm' });
  fireEvent.click(screen.getByRole('button', { name: 'Folder actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete folder…' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete folder' })).getByRole('button', { name: 'Delete folder' }));
  await screen.findByRole('heading', { name: /CS 251/ });
  expect((jsonStore.data.get('library') as { sources: { folderId: string }[] }).sources[0].folderId).toBe(library.folders[0].id);
  fireEvent.click(screen.getByRole('button', { name: 'Course actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete course…' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete course' })).getByRole('button', { name: 'Delete course' }));
  expect(await screen.findByRole('button', { name: /^book.pdf/ })).toBeTruthy();
  expect((jsonStore.data.get('library') as { sources: unknown[] }).sources).toHaveLength(1);
});
it('falls back to parser titles after cleanup failure and offers retry', async () => {
  provider.complete.mockRejectedValueOnce(new Error('offline'));
  const { container } = setup(); await upload(container);
  expect(screen.getByText('Heaps')).toBeTruthy();
  provider.complete.mockResolvedValue('{"s1":"Clean heaps", "s2":"Clean heapify"}');
  fireEvent.click(screen.getByRole('button', { name: 'Retry section titles' }));
  expect(await screen.findByText('Clean heaps')).toBeTruthy();
});
it('rejects non PDFs, reports ingest errors and retries the source', async () => {
  const { container } = setup();
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Opening your library' })).toBeNull());
  fireEvent.drop(screen.getByTestId('dropzone'), { dataTransfer: { files: [{ name: 'a.txt' }] } });
  expect((await screen.findByRole('alert')).textContent).toContain("isn't a PDF");
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  vi.mocked(loadIr).mockRejectedValueOnce(new Error('missing file'));
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [{ name: 'book.pdf', path: '/book.pdf' }] } });
  fireEvent.click(await screen.findByRole('button', { name: 'Retry book.pdf' }));
  fireEvent.click(screen.getByRole('button', { name: /book.pdf.*PDF/ }));
  expect(await screen.findByText('Heaps')).toBeTruthy();
});
it('original PDF tab loads native page images on demand', async () => {
  vi.mocked(pdfPage).mockResolvedValue({ url: 'asset://localhost/page.png', width: 600, height: 800 });
  const { container } = setup(); await upload(container);
  expect(pdfPage).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('tab', { name: 'Original PDF' }));
  expect(await screen.findByAltText('Page 1')).toBeTruthy();
  expect(container.querySelectorAll('[data-page]')).toHaveLength(8);
  expect(pdfPage).toHaveBeenCalledWith('/book.pdf', 1, expect.any(Number), expect.any(AbortSignal));
});
it('move-to-folder persists the chosen folder', async () => {
  const source = sourceFor('/book.pdf');
  const store = memoryJsonStore({ library: { folders: [{ id: 'f1', name: 'Course', emoji: '📚', openedAt: 1 }], sources: [source] } });
  setup({ jsonStore: store });
  await screen.findByRole('list', { name: 'Reading material' });
  await waitFor(() => expect(screen.queryByRole('list', { name: 'Being read' })).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Actions for book.pdf' }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'Course' }));
  await waitFor(() => expect((store.data.get('library') as { sources: { folderId: string }[] }).sources[0].folderId).toBe('f1'));
});
it('deleting a source asks first, then removes it, its cached IR and its videos', async () => {
  const source = sourceFor('/book.pdf'), other = sourceFor('/notes.pdf');
  const store = memoryJsonStore({ library: { folders: [], sources: [source, other] }, [`ir-${source.id}`]: { sections: [] } });
  const videos = fakeVideoStore([bundle('/book.pdf', 'v1'), bundle('/notes.pdf', 'v2')]);
  setup({ jsonStore: store, store: videos });
  await screen.findByRole('list', { name: 'Reading material' });
  await waitFor(() => expect(screen.queryByRole('list', { name: 'Being read' })).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Actions for book.pdf' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete…' }));
  expect((store.data.get('library') as { sources: unknown[] }).sources).toHaveLength(2); // nothing until confirmed
  fireEvent.click(within(screen.getByRole('group', { name: 'Delete book.pdf' })).getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect((store.data.get('library') as { sources: { pdfPath: string }[] }).sources.map(s => s.pdfPath)).toEqual(['/notes.pdf']));
  expect(store.data.has(`ir-${source.id}`)).toBe(false);
  expect((await videos.list()).map(v => v.id)).toEqual(['v2']);
});
it('does not overwrite durable sources when the library read fails', async () => {
  const store = memoryJsonStore();
  vi.spyOn(store, 'read').mockRejectedValue(new Error('unreadable store'));
  const write = vi.spyOn(store, 'write');
  setup({ jsonStore: store });
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'New course' }));
  fireEvent.change(screen.getByLabelText('Course name'), { target: { value: 'New' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create course' }));
  await screen.findByText(/The library has not loaded/);
  expect(write).not.toHaveBeenCalled();
});

it("the settings screen saves a GIPHY key", async () => {
  const { invoke } = await import("@tauri-apps/api/core");
  render(<Home />);
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  const dlg = screen.getByRole("main");
  expect(within(dlg).getByText(/^Off\. Add a free key/)).toBeTruthy();
  fireEvent.change(within(dlg).getByLabelText("GIPHY API key"), { target: { value: " abc " } });
  await act(async () => { fireEvent.click(within(dlg).getByRole("button", { name: "Save" })); });
  expect(invoke).toHaveBeenCalledWith("set_secret", { name: "giphy", value: "abc" });
  expect(within(dlg).getByText(/^On\./)).toBeTruthy();
  expect(localStorage.getItem("tangent.giphy.set")).toBe("1");
  expect(invoke).not.toHaveBeenCalledWith("get_secret", expect.anything());
});

it("shows gif on/off from the local flag without reading the secret", async () => {
  const { invoke } = await import("@tauri-apps/api/core");
  localStorage.setItem("tangent.giphy.set", "1");
  render(<Home />);
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  expect(screen.getByText(/^On\./)).toBeTruthy();
  expect(invoke).not.toHaveBeenCalledWith("get_secret", expect.anything());
});

it('shows honest progress while ingest is pending', async () => {
  vi.mocked(loadIr).mockImplementation((_path, report) => { report?.({ fraction: .4, label: 'Reading 12 pages · ~8 s' }); return new Promise(() => {}); });
  const { container } = setup();
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Opening your library' })).toBeNull());
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [{ name: 'book.pdf', path: '/book.pdf' }] } });
  expect((await screen.findAllByText('Reading 12 pages · ~8 s')).length).toBeGreaterThan(0);
  expect((screen.getByRole('progressbar', { name: 'Reading book.pdf' }) as HTMLProgressElement).value).toBe(.4);
});

it('shows parser titles while tidying, retains partial success and retries only missing titles', async () => {
  let finish!: (value: string) => void;
  provider.complete.mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve; }));
  const { container, jsonStore } = setup();
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Opening your library' })).toBeNull());
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [{ name: 'book.pdf', path: '/book.pdf' }] } });
  fireEvent.click(await screen.findByRole('button', { name: /^book.pdf/ }));
  expect(await screen.findByText('Tidying section titles…')).toBeTruthy();
  expect(screen.getByText('Heaps')).toBeTruthy();
  expect(screen.getByText('Heapify')).toBeTruthy();
  await act(async () => { finish('{"s1":"Binary heaps", "s2":null}'); });
  expect(await screen.findByText('Binary heaps')).toBeTruthy();
  expect(screen.getByText('Heapify')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Retry section titles' })).toBeTruthy();
  expect(jsonStore.data.has(`titles-${sourceFor('/book.pdf').id}`)).toBe(true);
  provider.complete.mockResolvedValue('{"s2":"Restoring heap order"}');
  fireEvent.click(screen.getByRole('button', { name: 'Retry section titles' }));
  expect(await screen.findByText('Restoring heap order')).toBeTruthy();
  expect(screen.getByText('Binary heaps')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Retry section titles' })).toBeNull();
});

it('opens a Settings screen, persists playback defaults, and returns to the library', async () => {
  setup();
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Playback' }));
  fireEvent.change(screen.getByLabelText(/^Speed/), { target: { value: '1.5' } });
  fireEvent.click(screen.getByLabelText(/^Captions/));
  expect(localStorage.getItem('tangent.speed')).toBe('1.5');
  expect(localStorage.getItem('tangent.cc')).toBe('off');
  fireEvent.click(screen.getByRole('button', { name: 'Updates & About' }));
  expect(screen.getByText(/^Version /)).toBeTruthy();
  expect(screen.getByText('Updates are available in the installed app')).toBeTruthy();
  expect(screen.queryByRole('navigation', { name: 'Library' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByRole('heading', { name: 'Welcome to Tangent' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  expect((screen.getByLabelText(/^Speed/) as HTMLSelectElement).value).toBe('1.5');
});

it('multi-drops PDFs immediately, skips duplicates and rejects other files while continuing FIFO', async () => {
  let finish!: (value: typeof ir) => void;
  vi.mocked(loadIr).mockImplementationOnce((_path, report) => {
    report?.({ fraction: .4, label: 'Reading PDF' });
    return new Promise(resolve => { finish = resolve; });
  });
  const existing = sourceFor('/book.pdf');
  const preparedStore = memoryJsonStore({ library: { folders: [], sources: [{ ...existing, pageCount: 8, thumbnailUrl: 'page.png' }] }, [`ir-${existing.id}`]: { ...ir, outline_version: 2 }, [`titles-${existing.id}`]: { signature: JSON.stringify(flat.map(s => [s.id, s.title])), titles: flat.map(s => s.title) } });
  setup({ jsonStore: preparedStore, store: fakeVideoStore([video]) });
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Opening your library' })).toBeNull());
  fireEvent.drop(screen.getByTestId('dropzone'), { dataTransfer: { files: [
    { name: 'a.pdf', path: '/a.pdf' }, { name: 'b.PDF', path: '/b.PDF' },
    { name: 'a.pdf', path: '/a.pdf' }, { name: 'notes.txt' }, { name: 'book.pdf', path: '/book.pdf' },
  ] } });
  await screen.findByText('b.PDF');
  // The row appears before the enqueue effect and the first read run; wait on queue state, not timing.
  await waitFor(() => expect(screen.getByText(/Reading 40%/)).toBeTruthy());
  expect(screen.getAllByText(/Queued/).length).toBeGreaterThan(0);
  expect(screen.getByRole('alert').textContent).toContain("isn't a PDF");
  expect(vi.mocked(loadIr).mock.calls.map(call => call[0])).toEqual(['/a.pdf']);
  fireEvent.drop(screen.getByTestId('dropzone'), { dataTransfer: { files: [{ name: 'c.pdf', path: '/c.pdf' }, { name: 'b.PDF', path: '/b.PDF' }] } });
  await screen.findByText('c.pdf');
  await waitFor(() => expect(screen.getAllByText(/Queued/).length).toBeGreaterThan(1));
  expect(screen.getByRole('button', { name: 'Add a textbook' })).toBeTruthy();
  expect(screen.getByRole('list', { name: 'All videos' })).toBeTruthy();
  await act(async () => { finish(ir); });
  await waitFor(() => expect(vi.mocked(loadIr).mock.calls.map(call => call[0])).toEqual(['/a.pdf', '/b.PDF', '/c.pdf']));
  expect((preparedStore.data.get('library') as { sources: unknown[] }).sources).toHaveLength(4);
});

it('multi-selects into the current folder and failure leaves the next file usable with retry', async () => {
  const jsonStore = memoryJsonStore({ library: { folders: [{ id: 'f1', name: 'Course', emoji: '📚', openedAt: 1 }], sources: [] } });
  vi.mocked(loadIr).mockRejectedValueOnce(new Error('bad PDF'));
  const { container } = setup({ jsonStore, route: { s: 'folder', folderId: 'f1' } });
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Opening your library' })).toBeNull());
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  expect(input.multiple).toBe(true);
  fireEvent.change(input, { target: { files: [{ name: 'a.pdf', path: '/a.pdf' }, { name: 'b.pdf', path: '/b.pdf' }] } });
  fireEvent.click(screen.getByRole('button', { name: 'Sources' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Retry a.pdf' }));
  await waitFor(() => expect(vi.mocked(loadIr)).toHaveBeenCalledTimes(3));
  expect(vi.mocked(loadIr).mock.calls.map(call => call[0])).toEqual(['/a.pdf', '/b.pdf', '/a.pdf']);
  expect((jsonStore.data.get('library') as { sources: { folderId: string }[] }).sources.map(s => s.folderId)).toEqual(['f1', 'f1']);
  await waitFor(() => expect(screen.getAllByText('PDF, 8 pages, 2 sections')).toHaveLength(2));
});

it('opening a queued PDF shares the background job instead of starting another ingest', async () => {
  let finish!: (value: typeof ir) => void;
  vi.mocked(loadIr).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  setup();
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Opening your library' })).toBeNull());
  fireEvent.drop(screen.getByTestId('dropzone'), { dataTransfer: { files: [{ name: 'a.pdf', path: '/a.pdf' }, { name: 'b.pdf', path: '/b.pdf' }] } });
  fireEvent.click(await screen.findByRole('button', { name: /^b.pdf/ }));
  await waitFor(() => expect(vi.mocked(loadIr)).toHaveBeenCalledTimes(1)); // reading starts a moment after the row shows
  await act(async () => { finish(ir); });
  expect(await screen.findByText('Heaps')).toBeTruthy();
  expect(vi.mocked(loadIr).mock.calls.map(call => call[0])).toEqual(['/a.pdf', '/b.pdf']);
});


it('requests native multi-selection and imports every returned PDF', async () => {
  Object.assign(window, { __TAURI_INTERNALS__: {} });
  vi.mocked(getCurrentWebview).mockReturnValue({ onDragDropEvent: vi.fn().mockResolvedValue(() => {}) } as unknown as ReturnType<typeof getCurrentWebview>);
  vi.mocked(open).mockResolvedValue(['/a.pdf', '/b.pdf']);
  setup();
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Opening your library' })).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Choose files' }));
  await screen.findByText('b.pdf');
  expect(open).toHaveBeenCalledWith({ multiple: true, filters: [{ name: 'Documents and photos', extensions: ['pdf', 'pptx', 'docx', 'jpg', 'jpeg', 'png', 'heic', 'webp'] }] });
  await waitFor(() => expect(vi.mocked(loadIr).mock.calls.map(call => call[0])).toEqual(['/a.pdf', '/b.pdf']));
});

it('native multi-drop passes all paths through validation and the queue', async () => {
  Object.assign(window, { __TAURI_INTERNALS__: {} });
  let drop!: (event: { payload: { type: string; paths: string[] } }) => void;
  vi.mocked(getCurrentWebview).mockReturnValue({ onDragDropEvent: vi.fn(callback => { drop = callback; return Promise.resolve(() => {}); }) } as unknown as ReturnType<typeof getCurrentWebview>);
  setup();
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Opening your library' })).toBeNull());
  act(() => drop({ payload: { type: 'drop', paths: ['/a.pdf', '/b.pdf', '/bad.txt'] } }));
  await screen.findByText('b.pdf');
  expect(screen.getByRole('alert').textContent).toContain("isn't a PDF");
  await waitFor(() => expect(vi.mocked(loadIr).mock.calls.map(call => call[0])).toEqual(['/a.pdf', '/b.pdf']));
});

it('opens a cached source immediately while an upload remains running and another is queued', async () => {
  const cached = sourceFor('/cached.pdf');
  const jsonStore = memoryJsonStore({
    library: { folders: [], sources: [{ ...cached, pageCount: 8, thumbnailUrl: 'cached.png' }] },
    [`titles-${cached.id}`]: { signature: JSON.stringify(flat.map(s => [s.id, s.title])), titles: flat.map(s => s.title) },
    [`ir-${cached.id}`]: { ...ir, outline_version: 2 },
  });
  let finish!: (value: typeof ir) => void;
  vi.mocked(loadIr).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  setup({ jsonStore });
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Opening your library' })).toBeNull());
  fireEvent.drop(screen.getByTestId('dropzone'), { dataTransfer: { files: [
    { name: 'a.pdf', path: '/a.pdf' }, { name: 'b.pdf', path: '/b.pdf' },
  ] } });
  await screen.findByText('b.pdf');
  await waitFor(() => expect(vi.mocked(loadIr).mock.calls.map(call => call[0])).toEqual(['/a.pdf']));
  fireEvent.click(screen.getByRole('button', { name: /^cached.pdf/ }));
  expect(await screen.findByText('Heaps')).toBeTruthy();
  expect(vi.mocked(loadIr).mock.calls.map(call => call[0])).toEqual(['/a.pdf']);
  expect(provider.complete).not.toHaveBeenCalled();
  await act(async () => { finish(ir); });
  await waitFor(() => expect(vi.mocked(loadIr).mock.calls.map(call => call[0])).toEqual(['/a.pdf', '/b.pdf']));
});

it('resumes unfinished library sources at startup without opening them', async () => {
  const source = sourceFor('/unfinished.pdf');
  const jsonStore = memoryJsonStore({ library: { folders: [], sources: [source] } });
  setup({ jsonStore });
  await waitFor(() => expect(provider.complete).toHaveBeenCalledTimes(1));
  await screen.findByText('PDF, 8 pages, 2 sections');
  expect(loadIr).toHaveBeenCalledTimes(1);
  expect(pdfPreview).toHaveBeenCalledWith('/unfinished.pdf');
  expect(screen.getByRole('heading', { name: 'Home' })).toBeTruthy();
});

it('library shortcuts open the new course sheet, file picker and Settings', async () => {
  const { container } = setup();
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Opening your library' })).toBeNull());
  fireEvent.keyDown(window, { key: 'n', ctrlKey: true, shiftKey: true });
  expect(screen.getByRole('dialog', { name: 'Create course' })).toBeTruthy();
  const picker = vi.spyOn(container.querySelector('input[type="file"]') as HTMLInputElement, 'click');
  fireEvent.keyDown(window, { key: 'o', ctrlKey: true });
  expect(picker).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(window, { key: ',', ctrlKey: true });
  expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy();
  fireEvent.keyDown(window, { key: '[', ctrlKey: true });
  expect(screen.getByRole('heading', { name: 'Welcome to Tangent' })).toBeTruthy();
});
it('accepts slides and Word docs and still rejects other files', async () => {
  setup();
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Opening your library' })).toBeNull());
  fireEvent.drop(screen.getByTestId('dropzone'), { dataTransfer: { files: [
    { name: 'deck.pptx', path: '/deck.pptx' }, { name: 'notes.DOCX', path: '/notes.DOCX' }, { name: 'pic.gif', path: '/pic.gif' },
  ] } });
  await screen.findByText('notes.DOCX');
  expect(screen.getByRole('alert').textContent).toContain("isn't a PDF");
  await waitFor(() => expect(vi.mocked(loadIr).mock.calls.map(call => call[0])).toEqual(['/deck.pptx', '/notes.DOCX']));
  expect(screen.getByRole('button', { name: /^deck.pptx/ }).textContent).toContain('Slides');
  expect(screen.getByRole('button', { name: /^notes.DOCX/ }).textContent).toContain('Document');
});
it('hidden Home ignores library and app shortcuts', async () => {
  const onNavigate = vi.fn();
  setup({ active: false, onNavigate });
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Opening your library' })).toBeNull());
  fireEvent.keyDown(window, { key: ',', ctrlKey: true });
  fireEvent.keyDown(window, { key: 'n', ctrlKey: true, shiftKey: true });
  expect(onNavigate).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog', { name: 'Create course' })).toBeNull();
});

it('counts unique photos before starting and cancels without saving or reading them', async () => {
  const { container, jsonStore } = setup();
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Opening your library' })).toBeNull());
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  for (const ext of ['.jpg', '.jpeg', '.png', '.heic', '.webp']) expect(input.accept).toContain(ext);
  fireEvent.change(input, { target: { files: [{ name: 'a.jpg', path: '/a.jpg' }, { name: 'b.png', path: '/b.png' }, { name: 'a.jpg', path: '/a.jpg' }] } });
  expect(screen.getByRole('dialog').textContent).toContain('Read 2 photos?');
  expect(loadIr).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(jsonStore.data.has('library')).toBe(false);
  fireEvent.change(input, { target: { files: [{ name: 'a.WEBP', path: '/a.WEBP' }, { name: 'b.HEIC', path: '/b.HEIC' }] } });
  fireEvent.click(screen.getByRole('button', { name: 'Read photos' }));
  await waitFor(() => expect(vi.mocked(loadIr).mock.calls.map(c => c[0])).toEqual(['/a.WEBP', '/b.HEIC']));
  expect(pdfPreview).not.toHaveBeenCalled();
});

it('does not re-transcribe a restored photo on launch; Transcribe again does it on request', async () => {
  const photo = sourceFor('/notes.jpg');
  const jsonStore = memoryJsonStore({ library: { folders: [], sources: [{ ...photo }] } });
  setup({ jsonStore });
  const again = await screen.findByRole('button', { name: 'Transcribe notes.jpg again' });
  await new Promise(r => setTimeout(r, 20));
  expect(vi.mocked(loadIr)).not.toHaveBeenCalled();
  fireEvent.click(again);
  await waitFor(() => expect(vi.mocked(loadIr).mock.calls.map(c => c[0])).toEqual(['/notes.jpg']));
  expect(screen.queryByRole('button', { name: 'Transcribe notes.jpg again' })).toBeNull();
});

it('defaults to the course map, opens a preselected section, and switches to the playlist in Settings', async () => {
  const flat = [['s1', 'Heaps', 1], ['s2', 'Heapify', 2], ['s3', 'Building a heap', 2]].map(([id, title, level]) => ({ id: `${id}`, title: `${title}`, level: Number(level), anchors: [{ page: 3 }] }));
  vi.mocked(listSections).mockResolvedValue(flat);
  const source = { ...sourceFor('/book.pdf'), folderId: 'stat' };
  const jsonStore = memoryJsonStore({
    library: { folders: [{ id: 'stat', name: 'Statistics', emoji: '', openedAt: 1 }], sources: [source] },
    [`ir-${source.id}`]: { ...ir, outline_version: 2 },
    [`titles-${source.id}`]: { signature: JSON.stringify(flat.map(s => [s.id, s.title])), titles: flat.map(s => s.title) },
  });
  setup({ jsonStore, store: fakeVideoStore([{ ...video, source: { ...video.source, sectionId: 's2' } }]) });
  const sidebar = () => within(screen.getByRole('navigation', { name: 'Library' }));
  fireEvent.click(await sidebar().findByRole('button', { name: 'Statistics' }));
  expect(await screen.findByText('1 of 2 sections made, 0 watched')).toBeTruthy();
  fireEvent.contextMenu(screen.getByRole('checkbox', { name: /Building/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Open in the book' }));
  expect((screen.getByRole('treeitem', { name: /Building/ })).getAttribute('aria-selected')).toBe('true');
  expect(provider.complete).not.toHaveBeenCalled();
  fireEvent.click(sidebar().getByRole('button', { name: 'Settings' }));
  const choice = screen.getByLabelText('Course page') as HTMLSelectElement;
  expect(choice.value).toBe('map');
  fireEvent.change(choice, { target: { value: 'playlist' } });
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  fireEvent.click(sidebar().getByRole('button', { name: 'Statistics' }));
  expect(within(screen.getByRole('list', { name: 'Lessons' })).getByText('Saved heaps')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Resume lesson 1' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Sources' }));
  expect(screen.getByRole('button', { name: /^book.pdf/ })).toBeTruthy();
  fireEvent.click(sidebar().getByRole('button', { name: 'Settings' }));
  expect((screen.getByLabelText('Course page') as HTMLSelectElement).value).toBe('playlist');
  fireEvent.change(screen.getByLabelText('Course page'), { target: { value: 'map' } });
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  fireEvent.click(sidebar().getByRole('button', { name: 'Statistics' }));
  expect(screen.getByRole('navigation', { name: 'Chapters' })).toBeTruthy();
});

it('shows failed uploads in a course on Home', async () => {
  const source = { ...sourceFor('/book.pdf'), folderId: 'stat' };
  vi.mocked(loadIr).mockRejectedValueOnce(new Error('bad PDF'));
  setup({ jsonStore: memoryJsonStore({ library: { folders: [{ id: 'stat', name: 'Statistics', emoji: '', openedAt: 1 }], sources: [source] } }) });
  const uploads = await screen.findByRole('region', { name: 'Uploads' });
  expect(await within(uploads).findByRole('button', { name: 'Retry book.pdf' })).toBeTruthy();
});

/** A course with one book, and a job owner whose videos never finish by themselves. */
function makingSetup() {
  vi.mocked(invoke).mockImplementation(async (_cmd, args) => (args as { method?: string } | undefined)?.method === 'section_text' ? 'Heaps are trees.' : null);
  const book = { ...sourceFor('/book.pdf'), folderId: 'c1', pageCount: 8, thumbnailUrl: 'x' };
  const jsonStore = memoryJsonStore({ library: { folders: [{ id: 'c1', name: 'Course', emoji: '📚', openedAt: 1 }], sources: [book] }, [`ir-${book.id}`]: { ...ir, outline_version: 2 } });
  const store = fakeVideoStore(), signals: AbortSignal[] = [];
  const jobs = videoJobs({ store: jsonStore, videoStore: store, session: o => { signals.push(o.signal!); return { next: () => new Promise(() => {}), return: async () => ({ done: true as const, value: undefined }) }; } });
  const ask = (title: string, sectionIds: string[], detail: 'standard' | 'overview' = 'standard') => act(async () => { await jobs.start({ title, detail, parts: [{ pdfPath: '/book.pdf', sectionIds, name: 'book.pdf', ir }] }); });
  return { jsonStore, store, jobs, signals, ask, bookId: book.id };
}
it('the sidebar shows what is being made and what waits, and can stop, continue and remove it', async () => {
  const { jobs, ask, ...given } = makingSetup();
  const { onOpenVideo } = setup({ jsonStore: given.jsonStore, store: given.store, jobs });
  await ask('Heaps', ['s1']); await ask('Short heaps', ['s1'], 'overview');
  const list = within(await screen.findByRole('list', { name: 'Videos being made' }));
  expect(list.getAllByRole('listitem').map(li => li.textContent)).toEqual(['HeapsBeing madeStop', 'Short heapsWaitingRemove']);
  fireEvent.click(list.getByRole('button', { name: /^Heaps/ }));
  expect(onOpenVideo).toHaveBeenCalledWith(expect.objectContaining({ id: jobs.snapshot()[0].id }));
  await act(async () => { fireEvent.click(list.getByRole('button', { name: 'Remove Short heaps' })); });
  await act(async () => { fireEvent.click(list.getByRole('button', { name: 'Stop making Heaps' })); });
  expect(list.getAllByRole('listitem').map(li => li.textContent)).toEqual(['HeapsPausedContinueRemove']);
  await act(async () => { fireEvent.click(list.getByRole('button', { name: 'Continue Heaps' })); });
  await waitFor(() => expect(list.getByText('Being made')).toBeTruthy());
});
it('a section being made says so on the trail and opens its video instead of being picked again', async () => {
  vi.mocked(listSections).mockResolvedValue([flat[0], { ...flat[1], level: 1 }]);
  const { jobs, ask, ...given } = makingSetup();
  const { onOpenVideo } = setup({ jsonStore: given.jsonStore, store: given.store, jobs, route: { s: 'folder', folderId: 'c1' } });
  expect(await screen.findByRole('checkbox', { name: /^Heaps/ })).toBeTruthy();
  await ask('Heaps', ['s1']);
  expect(screen.queryByRole('checkbox', { name: /^Heaps/ })).toBeNull();
  expect(screen.getByRole('checkbox', { name: /Heapify/ })).toBeTruthy();
  fireEvent.click(within(document.querySelector('.tl-trail') as HTMLElement).getByRole('button', { name: /Heaps.*Being made/ }));
  expect(onOpenVideo).toHaveBeenCalledWith(expect.objectContaining({ id: jobs.snapshot()[0].id }), undefined);
});
it('deleting a file while its video is made ends the making and leaves nothing behind', async () => {
  const { jobs, ask, signals, ...given } = makingSetup();
  const { container } = setup({ jsonStore: given.jsonStore, store: given.store, jobs, route: { s: 'folder', folderId: 'c1' } });
  await ask('Heaps', ['s1']);
  await waitFor(() => expect(signals).toHaveLength(1));
  fireEvent.click(await screen.findByRole('button', { name: 'Sources' }));
  fireEvent.contextMenu(screen.getByRole('button', { name: /^book.pdf/ }));
  fireEvent.click(await screen.findByRole('menuitem', { name: /Remove|Delete/ }));
  await act(async () => { fireEvent.click(within(container).getByRole('button', { name: 'Delete' })); });
  await waitFor(() => expect((given.jsonStore.data.get('library') as { sources: unknown[] }).sources).toEqual([]));
  expect(signals[0].aborted).toBe(true);
  expect(jobs.snapshot()).toEqual([]);
  expect([...given.jsonStore.data.keys()].filter(k => /^(job|ir)-/.test(k))).toEqual([]);
});

it('lists pinned courses first on Home and in the sidebar and hides videos owned by hidden folders', async () => {
  const hiddenSource = { ...sourceFor('/book.pdf'), folderId: 'hidden-folder' };
  const folders = [
    { id: 'a', name: 'Algebra', emoji: '', openedAt: 10 },
    { id: 'z', name: 'Zoology', emoji: '', openedAt: 1, pinned: true },
    { id: 'h', name: 'Hidden', emoji: '', openedAt: 11, hidden: true },
    { id: 'hidden-folder', name: 'Hidden folder', emoji: '', openedAt: 11, parentId: 'h' },
  ];
  const store = fakeVideoStore([video]);
  setup({ jsonStore: memoryJsonStore({ library: { folders, sources: [hiddenSource] } }), store });
  const recent = within(await screen.findByRole('list', { name: 'Recent courses' }));
  expect(recent.getAllByRole('listitem').map(li => li.querySelector('strong')?.textContent)).toEqual(['Zoology', 'Algebra']);
  const sidebar = within(screen.getByRole('navigation', { name: 'Library' }));
  expect(sidebar.getAllByRole('button').filter(b => ['Zoology', 'Algebra'].includes(b.textContent ?? '')).map(b => b.textContent)).toEqual(['Zoology', 'Algebra']);
  expect(within(sidebar.getByRole('list', { name: 'Pinned courses' })).getByRole('button', { name: 'Zoology' })).toBeTruthy();
  expect(sidebar.queryByRole('button', { name: 'Hidden folder' })).toBeNull();
  expect(screen.queryByText('Saved heaps')).toBeNull();
  expect(store.bundles.has(video.id)).toBe(true);
  fireEvent.click(sidebar.getByRole('button', { name: 'Hidden courses, 1' }));
  fireEvent.click(sidebar.getByRole('button', { name: 'Hidden' }));
  expect(await screen.findByRole('heading', { name: 'Hidden', level: 1 })).toBeTruthy();
});

it('edits a course in one sheet: name, drawing, colour, pin and hide', async () => {
  const jsonStore = memoryJsonStore({ library: { folders: [{ id: 'a', name: 'Algebra', emoji: 'curve', openedAt: 10 }], sources: [] } });
  setup({ jsonStore });
  fireEvent.click(await within(await screen.findByRole('navigation', { name: 'Library' })).findByRole('button', { name: 'Algebra' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Edit course' }));
  const sheet = within(screen.getByRole('dialog', { name: 'Edit course' }));
  const look = sheet.getByRole('button', { name: 'Icon and colour: Curve, Sky' });
  expect(document.activeElement).toBe(sheet.getByLabelText('Course name'));
  expect(sheet.queryByRole('radio')).toBeNull();
  fireEvent.click(look);
  expect((sheet.getByRole('radio', { name: 'Curve' }) as HTMLInputElement).checked).toBe(true);
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' }); // closes the panel, not the sheet
  expect(sheet.queryByRole('radio')).toBeNull(); expect(document.activeElement).toBe(look);
  fireEvent.click(look); expect(document.activeElement).toBe(sheet.getByRole('radio', { name: 'Sky' }));
  fireEvent.keyDown(document.activeElement!, { key: 'Tab' }); act(() => sheet.getByRole('switch', { name: 'Pin to the top' }).focus());
  await waitFor(() => expect(sheet.queryByRole('radio')).toBeNull());
  fireEvent.click(look); fireEvent.click(sheet.getByRole('radio', { name: 'Gold' }));
  fireEvent.change(sheet.getByLabelText('Course name'), { target: { value: 'Algebra II' } });
  fireEvent.click(sheet.getByRole('radio', { name: 'Matrix' }));
  fireEvent.pointerDown(sheet.getByLabelText('Course name'));
  expect(sheet.queryByRole('radio')).toBeNull();
  fireEvent.click(sheet.getByRole('switch', { name: 'Pin to the top' }));
  fireEvent.click(sheet.getByRole('button', { name: 'Save' }));
  await screen.findByRole('heading', { name: 'Algebra II' });
  expect((jsonStore.data.get('library') as { folders: unknown[] }).folders[0]).toMatchObject({ name: 'Algebra II', emoji: 'matrix', color: 'gold', pinned: true, hidden: false });
});
