import { cleanup, fireEvent, render, screen, act, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { loadIr } from "./library";
import App from "./App";
import { memoryJsonStore, sourceFor } from "./storage/store";
import { readWatchProgress } from "./storage/watchProgress";
import { fakeVideoStore, type VideoBundle } from "./storage/videos";
import { scene, timeline } from "@motion/stage/demo";

vi.mock('./home/api', async orig => ({ ...(await orig<typeof import('./home/api')>()), listSections: vi.fn().mockResolvedValue([]), pdfPreview: vi.fn().mockResolvedValue({ pages: 1, thumbnailUrl: 'page.png' }) }));
vi.mock("./library", async orig => ({ ...(await orig<typeof import("./library")>()), loadIr: vi.fn().mockResolvedValue({ sections: [] }) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), convertFileSrc: (p: string) => p }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("@/Stage", () => ({ default: () => null }));
Element.prototype.scrollTo ??= function () {};
globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof IntersectionObserver;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("tangent.checksPassed", "1");
  vi.mocked(invoke).mockImplementation(async cmd => (cmd === "get_secret" ? null : undefined));
  vi.stubGlobal("Audio", class extends EventTarget {
    currentTime = 0; readyState = 4; preload = "";
    play = vi.fn().mockResolvedValue(undefined); pause = vi.fn();
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const vid: VideoBundle = { id: "v1", title: "Heaps", createdAt: 5, complete: true, source: { pdfPath: "/b.pdf", sectionId: "s1", sectionTitle: "Heaps" },
  scenes: [{ sceneId: "s1", scene, timeline, audioFile: "/a.wav", durationSec: timeline.totalSec }] };
const provider = { complete: vi.fn() };

it("home opens the study desk with saved videos and no demo", async () => {
  render(<App provider={provider} store={memoryJsonStore()} videoStore={fakeVideoStore([vid])} />);
  expect(screen.getByTestId("dropzone")).toBeTruthy();
  expect(screen.queryByText(/project/i)).toBeNull();
  expect(await screen.findByRole("list", { name: "All videos" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /demo/i })).toBeNull();
});

it("opening a saved video plays it under its title; Back returns home", async () => {
  render(<App provider={provider} store={memoryJsonStore()} videoStore={fakeVideoStore([vid])} />);
  fireEvent.click(await screen.findByText("Heaps"));
  expect(await screen.findByRole("heading", { name: "Heaps" })).toBeTruthy();
  expect(await screen.findByRole("slider")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(await screen.findByRole("list", { name: "All videos" })).toBeTruthy();
});

it("Back from a saved video restores the source and its folder", async () => {
  const source = { ...sourceFor('/b.pdf'), folderId: 'f1' };
  const store = memoryJsonStore({ library: { folders: [{ id: 'f1', name: 'Course', emoji: '📚', openedAt: 1 }], sources: [source] }, [`ir-${source.id}`]: { sections: [] } });
  vi.mocked(invoke).mockImplementation(async cmd => cmd === 'sidecar_call' ? [] : null);
  render(<App provider={provider} store={store} videoStore={fakeVideoStore([vid])} initial={{ s: 'source', sourceId: source.id, folderId: 'f1' }} />);
  fireEvent.click(within(await screen.findByRole('list', { name: 'Videos from this file' })).getByText('Heaps'));
  await screen.findByRole('slider');
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByRole('heading', { name: 'b.pdf' })).toBeTruthy();
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('button', { name: 'Course' }));
  expect(await screen.findByRole('heading', { name: 'Course' })).toBeTruthy();
});

it('routes the Home gear to Settings and its back button to Home', async () => {
  render(<App provider={provider} store={memoryJsonStore()} videoStore={fakeVideoStore([])} />);
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy();
  expect(screen.queryByTestId('dropzone')).toBeNull();
  expect(screen.queryByRole('navigation', { name: 'Library' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByRole('heading', { name: 'Welcome to Tangent' })).toBeTruthy();
});


it('continues the upload queue during saved-video playback and keeps its status on return', async () => {
  let finish!: (value: { sections: [] }) => void;
  vi.mocked(loadIr).mockClear().mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<App provider={provider} store={memoryJsonStore({ library: { folders: [], sources: [{ ...sourceFor('/b.pdf'), pageCount: 1, thumbnailUrl: 'page.png' }] }, [`ir-${sourceFor('/b.pdf').id}`]: { sections: [], outline_version: 2 } })} videoStore={fakeVideoStore([vid])} />);
  await screen.findByRole('list', { name: 'All videos' });
  fireEvent.drop(screen.getByTestId('dropzone'), { dataTransfer: { files: [{ name: 'a.pdf', path: '/a.pdf' }, { name: 'c.pdf', path: '/c.pdf' }] } });
  await screen.findByText('c.pdf');
  fireEvent.click(screen.getByText('Heaps'));
  await screen.findByRole('slider');
  await act(async () => { finish({ sections: [] }); });
  await waitFor(() => expect(vi.mocked(loadIr).mock.calls.map(call => call[0])).toEqual(['/a.pdf', '/c.pdf']));
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  await screen.findByRole('list', { name: 'All videos' });
  await waitFor(() => expect(within(screen.getByRole('list', { name: 'Reading material' })).getAllByRole('listitem')).toHaveLength(3));
});

it("holds the library until Claude checks pass", async () => {
  localStorage.removeItem("tangent.checksPassed");
  vi.mocked(invoke).mockImplementation(async cmd => cmd === "launch_checks"
    ? { installed: "missing", version: null, signedIn: "skipped" } : null);
  render(<App provider={provider} store={memoryJsonStore()} videoStore={fakeVideoStore([])} />);
  expect(await screen.findByRole("heading", { name: "Before you start" })).toBeTruthy();
  expect(screen.queryByTestId("dropzone")).toBeNull();
  expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(true);
  vi.mocked(invoke).mockImplementation(async cmd => cmd === "launch_checks"
    ? { installed: "ok", version: "2.1.44 (Claude Code)", signedIn: "ok" } : null);
  fireEvent.click(screen.getByRole("button", { name: "Re-check" }));
  await waitFor(() => expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(await screen.findByRole("heading", { name: "Welcome to Tangent" })).toBeTruthy();
  expect(localStorage.getItem("tangent.checksPassed")).toBe("1");
});

it("opens without an AI for now, and asks again next time", async () => {
  localStorage.removeItem("tangent.checksPassed");
  vi.mocked(invoke).mockImplementation(async cmd => cmd === "launch_checks"
    ? { installed: "missing", version: null, signedIn: "skipped" } : null);
  render(<App provider={provider} store={memoryJsonStore()} videoStore={fakeVideoStore([])} />);
  fireEvent.click(await screen.findByRole("button", { name: "Do this later" }));
  expect(await screen.findByRole("heading", { name: "Welcome to Tangent" })).toBeTruthy();
  expect(localStorage.getItem("tangent.checksPassed")).toBeNull();
});

it('opens Settings by shortcut while watching, with hidden library shortcuts disabled', async () => {
  render(<App provider={provider} store={memoryJsonStore()} videoStore={fakeVideoStore([vid])} initial={{ s: 'watch', video: vid }} />);
  await screen.findByRole('slider');
  fireEvent.keyDown(window, { key: ',', ctrlKey: true });
  expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy();
  expect(screen.queryByRole('slider')).toBeNull();
});


it("loads cached source passages for the tutor when replaying saved passage ids", async () => {
  const source = "Evaporation converts liquid into vapor.";
  const store = memoryJsonStore({ [`ir-${sourceFor('/b.pdf').id}`]: { sections: [
    { id: "s1", title: "Heaps", level: 1, anchors: [], children: [], passages: [{ id: "p2", markdown: source, boxes: [] }] },
  ] } });
  const complete = vi.fn().mockResolvedValue(JSON.stringify({ answer: "The liquid turns into vapor.", annotations: [] }));
  const video = { ...vid, scenes: vid.scenes.map(s => ({ ...s, passageIds: s.scene.beats.map(() => ["p2"]) })) };
  render(<App provider={{ complete }} store={store} videoStore={fakeVideoStore([video])} initial={{ s: "watch", video }} />);
  await screen.findByRole("slider");
  fireEvent.click(screen.getByRole("button", { name: "Chat" }));
  const box = screen.getByLabelText("Ask about this moment");
  fireEvent.change(box, { target: { value: "Why does a puddle disappear?" } });
  fireEvent.keyDown(box, { key: "Enter" });
  await screen.findByText("The liquid turns into vapor.");
  expect(complete.mock.calls[0][0]).toContain(source);
});

it("saves player position, resumes it, and keeps watched status after replay", async () => {
  render(<App provider={provider} store={memoryJsonStore()} videoStore={fakeVideoStore([vid])} />);
  const open = async (area: string, button = 'Heaps') => {
    fireEvent.click(within(await screen.findByRole('region', { name: area })).getByRole('button', { name: button }));
    const seek = await screen.findByRole('slider', { name: 'Seek' }) as HTMLInputElement;
    await waitFor(() => expect(Number(seek.max)).toBe(timeline.totalSec));
    return seek;
  };
  const back = () => fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  const first = await open('Video library');
  const half = timeline.totalSec / 2;
  fireEvent.change(first, { target: { value: String(half) } });
  back();
  expect(readWatchProgress(vid.id)).toMatchObject({ watched: false });
  expect(readWatchProgress(vid.id)?.position).toBeCloseTo(half, 1);
  const resumed = await open('Continue watching', 'Resume Heaps');
  await waitFor(() => expect(Number(resumed.value)).toBeCloseTo(half, 1));
  fireEvent.change(resumed, { target: { value: String(timeline.totalSec * .96) } });
  back();
  expect(readWatchProgress(vid.id)?.watched).toBe(true);
  expect(screen.queryByRole('region', { name: 'Continue watching' })).toBeNull();
  const replay = await open('Video library');
  expect(Number(replay.value)).toBe(0);
  fireEvent.change(replay, { target: { value: String(half) } });
  back();
  expect(readWatchProgress(vid.id)?.watched).toBe(true);
});

it("names the video and its course at the top of the player", async () => {
  const source = { ...sourceFor('/b.pdf'), folderId: 'f1' };
  const store = memoryJsonStore({ library: { folders: [{ id: 'f1', name: 'Algorithms', emoji: '', color: 'gold', openedAt: 1 }], sources: [source] } });
  render(<App provider={provider} store={store} videoStore={fakeVideoStore([vid])} />);
  fireEvent.click(within(await screen.findByRole('list', { name: 'All videos' })).getByText('Heaps'));
  await screen.findByRole('slider');
  const top = screen.getByRole('heading', { name: 'Heaps' });
  expect(top.querySelector('.tl-drawing')).toBeTruthy();
  expect(top.style.getPropertyValue('--c')).toBe('#e6be62');
  expect(screen.getByRole('button', { name: 'Back' }).title).toBe('Back to Algorithms');
  fireEvent.click(within(top).getByRole('button', { name: 'Heaps' }));
  expect(await screen.findByRole('heading', { name: 'Algorithms' })).toBeTruthy();
  expect(screen.queryByRole('slider')).toBeNull();
});

it("reads the current textbook PDF even when its saved outline is missing", async () => {
  const other = { ...sourceFor("/other.pdf"), sectionId: "s2", sectionTitle: "Other" };
  const bundle = { ...vid, source: { ...vid.source, id: sourceFor(vid.source.pdfPath).id, also: [other] },
    scenes: vid.scenes.map(scene => ({ ...scene, sourceIds: scene.scene.beats.map(() => other.id) })) };
  vi.mocked(invoke).mockImplementation(async cmd => cmd === "pdf_page" ? { path: "/preview.png", width: 600, height: 800 } : null);
  render(<App provider={provider} store={memoryJsonStore()} videoStore={fakeVideoStore([bundle])} initial={{ s: "watch", video: bundle }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Textbook" }));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("pdf_page", expect.objectContaining({ path: "/other.pdf", page: 1 })));
});

it("opens and leaves a video through the engine's own transition", async () => {
  const calls: (() => void)[] = [];
  const start = vi.fn((update: () => void) => { calls.push(update); return { ready: Promise.reject(new Error("skipped")) }; });
  Object.assign(document, { startViewTransition: start });
  try {
    render(<App provider={provider} store={memoryJsonStore({})} videoStore={fakeVideoStore([vid])} />);
    fireEvent.click(within(await screen.findByRole('list', { name: 'All videos' })).getByText('Heaps'));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('slider')).toBeNull(); // not before the engine has its picture of the page
    act(() => calls[0]());
    await screen.findByRole('slider');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(start).toHaveBeenCalledTimes(2);
    act(() => calls[1]());
    expect(screen.queryByRole('slider')).toBeNull();
  } finally { Reflect.deleteProperty(document, 'startViewTransition'); }
});
