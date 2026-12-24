import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StrictMode, useEffect } from "react";
import App from "./App";
import type Home from "./home/Home";
import type PlayerScreen from "./player/PlayerScreen";
import type { JobRequest } from "./pipeline/jobs";
import { startSession } from "./pipeline/session";
import { withFormulas } from "./library";
import type { IR } from "./home/api";
import { memoryJsonStore, sourceFor } from "./storage/store";
import { fakeVideoStore } from "./storage/videos";

const { player, home } = vi.hoisted(() => ({ player: vi.fn(), home: vi.fn() }));
vi.mock("./home/Home", () => ({ default: (props: React.ComponentProps<typeof Home>) => { home(props); return null; } }));
vi.mock("./menu", () => ({ startMenuBridge: () => {}, syncMenu: () => {} }));
vi.mock("./media/giphy", () => ({ giphyKey: async () => null }));
vi.mock("./devlog", () => ({ devlog: vi.fn(), devMode: async () => [false, ""] }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => undefined), convertFileSrc: (p: string) => p }));
vi.mock("./library", () => ({ withFormulas: vi.fn(async (_: string, ir: IR) => ir) }));
vi.mock("./home/api", async orig => ({ ...(await orig<typeof import("./home/api")>()), sectionsText: vi.fn(async (ir: IR) => String(ir.sections[0].markdown)) }));
/** Holds every session after its first scene until the test lets it end. */
const gate = vi.hoisted(() => ({ open: () => {}, wait: Promise.resolve() }));
vi.mock("./pipeline/session", () => ({ startSession: vi.fn((o: Parameters<typeof startSession>[0]) => (async function* () {
  yield await o.onScene!({ type: "scene", sceneId: "scene-1", scene: { scene: "s", objects: [], beats: [] }, timeline: { totalSec: 1 } as never, wavPath: "/a.wav", generationMs: 1 }, 0);
  await gate.wait;
})()) }));
vi.mock("./player/PlayerScreen", () => ({ default: (props: React.ComponentProps<typeof PlayerScreen>) => {
  player(props);
  useEffect(() => { void (async () => { for await (const _ of props.stream); })(); }, [props.stream]);
  return null;
} }));

beforeEach(() => { vi.clearAllMocks(); gate.wait = Promise.resolve(); localStorage.setItem("tangent.checksPassed", "1"); });
afterEach(cleanup);
const ir = (text: string): IR => ({ sections: [{ id: "s1", title: "Topic", level: 1, children: [], anchors: [{ page: 1 }], markdown: text,
  passages: [{ id: "p1", markdown: text, boxes: [] }], figures: [{ id: "f1", caption: text, image_path: "/f.png" }], exercises: [{ id: "e1", markdown: text }],
}] });

const hold = () => { gate.wait = new Promise(resolve => { gate.open = resolve; }); };
const last = () => player.mock.calls[player.mock.calls.length - 1][0] as React.ComponentProps<typeof PlayerScreen>;
const library = () => home.mock.calls[home.mock.calls.length - 1][0] as React.ComponentProps<typeof Home>;
const start = (title = "Topic", detail: JobRequest["detail"] = "standard", extras?: Parameters<NonNullable<React.ComponentProps<typeof Home>["onStart"]>>[3]) =>
  act(async () => { await library().onStart!(["s1"], ir("Arrays grow."), { pdfPath: "/a.pdf", title, detail }, extras); });
const app = (videoStore = fakeVideoStore(), store = memoryJsonStore()) => { render(<StrictMode><App store={store} videoStore={videoStore} /></StrictMode>); return { videoStore, store }; };

it.each([false, true])("prepares, saves and follows sources through one path (multi=%s)", async multi => {
  const { videoStore } = app();
  await start("Topic", "standard", multi ? [{ pdfPath: "/b.pdf", sectionIds: ["s1"], ir: ir("Trees branch."), name: "Trees" }] : undefined);
  await waitFor(() => expect(startSession).toHaveBeenCalledTimes(1)); // once, also in StrictMode
  const opts = vi.mocked(startSession).mock.calls[0][0];
  const ids = [sourceFor("/a.pdf").id, sourceFor("/b.pdf").id];
  expect(withFormulas).toHaveBeenCalledTimes(multi ? 2 : 1);
  expect(opts.sources).toEqual((multi ? ids : ids.slice(0, 1)).map((id, i) => ({ id, markdown: i ? "Trees branch." : "Arrays grow." })));
  expect(opts.irSection.passages?.map(p => p.id)).toEqual(multi ? ids.map(id => `${id}/p1`) : ["p1"]);
  expect(opts.irSection.figures).toHaveLength(multi ? 2 : 1);
  expect(opts.irSection.exercises).toHaveLength(multi ? 2 : 1);
  await waitFor(() => expect([...videoStore.bundles.values()][0]?.complete).toBe(true));
  const source = [...videoStore.bundles.values()][0].source;
  expect(source).toMatchObject({ pdfPath: "/a.pdf", sectionId: "s1", sectionTitle: "Topic" });
  expect(source.also).toEqual(multi ? [{ id: ids[1], pdfPath: "/b.pdf", sectionId: "s1", sectionTitle: "Trees" }] : undefined);
  await waitFor(() => expect(last().section).toBe(multi ? "Arrays grow.\n\nTrees branch." : "Arrays grow."));
  expect(last().followSources?.map(s => s.passages[0].id)).toEqual(multi ? ids.map(id => `${id}/p1`) : undefined);
});

it("leaving the player stops nothing, and the way back leads to the same video", async () => {
  hold();
  const { videoStore } = app();
  await start();
  await waitFor(() => expect(videoStore.bundles.size).toBe(1));
  const { stream, videoId } = last(), { signal } = vi.mocked(startSession).mock.calls[0][0];
  act(() => last().onBack!());
  act(() => library().onNavigate!({ s: "settings" }));
  expect(library().active).toBe(true);
  expect(signal!.aborted).toBe(false);
  act(() => library().onOpenVideo!([...videoStore.bundles.values()][0]));
  expect(last()).toMatchObject({ videoId, stream });
  act(() => last().onBack!());
  await start(); // the same request again
  expect(last().videoId).toBe(videoId);
  await act(async () => { gate.open(); });
  await waitFor(() => expect(videoStore.bundles.get(videoId!)?.complete).toBe(true));
  expect(startSession).toHaveBeenCalledTimes(1);
});

it("a second video waits its turn without taking the screen, and says so when opened", async () => {
  hold();
  const { videoStore } = app();
  await start();
  await waitFor(() => expect(videoStore.bundles.size).toBe(1));
  act(() => last().onBack!());
  await start("Second", "overview");
  expect(library().active).toBe(true);
  const waiting = library().jobs!.snapshot()[1];
  expect(waiting).toMatchObject({ title: "Second", state: "waiting" });
  act(() => library().onOpenVideo!({ ...[...videoStore.bundles.values()][0], id: waiting.id }));
  expect(last().hold?.text).toBe("Waiting. “Topic” is being made first.");
  await act(async () => { gate.open(); });
  await waitFor(() => expect(startSession).toHaveBeenCalledTimes(2));
  expect(last().hold).toBeUndefined();
});

it("a preparation that fails shows its reason with Continue, instead of loading forever", async () => {
  vi.mocked(withFormulas).mockRejectedValueOnce(new Error("sidecar stopped working: gone"));
  app();
  await start();
  await waitFor(() => expect(last().hold?.text).toMatch(/^Couldn't make this video\. The part of Tangent/));
  expect(last().hold!.action!.label).toBe("Continue");
  await act(async () => { last().hold!.action!.run(); });
  await waitFor(() => expect(startSession).toHaveBeenCalledTimes(1));
});
