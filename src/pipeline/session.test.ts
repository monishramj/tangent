// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { startSession } from "./session";
import type { PipelineEvent } from "./streamVideo";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), convertFileSrc: (path: string) => `asset://${path}` }));
vi.mock("@tauri-apps/api/path", () => ({ tempDir: async () => "/tmp", join: async (...parts: string[]) => parts.join("/") }));
const say = "Arrays grow.";
const script = JSON.stringify({ outline: "Nothing remains.", beats: Array.from({ length: 3 }, () => ({ say, visualIntent: "Show an array" })) });
const scene = JSON.stringify({ beats: [{ say, template: "callout", variant: "box", data: { text: "Arrays grow" } }, { say, template: "list", variant: "column", data: { items: [{ text: "Arrays" }, { text: "Grow" }] } }, { say, template: "array", variant: "default", data: { values: [1, 2] } }] });
// Route by prompt content, not call order: the checkpoint side call runs concurrently with scenes.
const route = (prompt: string) => prompt.includes("Rewrite the textbook section") ? (prompt.includes("PART 1:") ? script : "[]") : prompt.startsWith("Write checkpoint questions") ? "[]" : scene;
const audio = { wavPath: "/fake.wav", sec: 6,
  words: Array.from({ length: 3 }, (_, i) => [{ word: "Arrays", start: i * 2, end: i * 2 + 1 }, { word: "grow.", start: i * 2 + 1, end: i * 2 + 2 }]).flat(),
  segments: Array.from({ length: 3 }, (_, i) => ({ start: i * 2, end: i * 2 + 2 })) };
beforeEach(() => { vi.mocked(invoke).mockReset(); });
afterEach(() => vi.unstubAllGlobals());

it.each(["claude", "codex"])("generates playable scenes with %s through fake IPC", async provider => {
  vi.stubGlobal("localStorage", { getItem: () => provider === "codex" ? "codex" : null });
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "begin_request") return 1;
    if (command === "cancel_request") return null;
    const a = args as { prompt: string; params: { out_path: string } };
    if (command === "llm_complete") return route(a.prompt);
    return { wav_path: a.params.out_path, sec: audio.sec, words: audio.words, segments: audio.segments };
  });
  const session = startSession({ film: null, irSection: { markdown: "Source arrays." } });
  expect(session.status()).toBe("idle");
  const events: PipelineEvent[] = [];
  for await (const event of session) events.push(event);
  if (events[0].type === "error") throw events[0].error;
  expect(events).toHaveLength(2);
  expect(events[1]).toMatchObject({ type: "checkpoints", items: [] });
  expect(events[0]).toMatchObject({ type: "scene", sceneId: "scene-1", wavPath: expect.stringMatching(/^\/tmp\/tangent-.*\.wav$/) });
  expect(session.status()).toBe("done");
  expect(invoke).toHaveBeenCalledWith("llm_complete", expect.objectContaining({ provider, model: "sonnet", prompt: expect.stringContaining("Source arrays.") }));
  expect(invoke).toHaveBeenCalledWith("sidecar_call", expect.objectContaining({ method: "tts_align", requestId: 1 }));
  expect(invoke).toHaveBeenCalledWith("cancel_request", { requestId: 1 });
});

it("accepts provider and TTS overrides without IPC", async () => {
  const complete = vi.fn(async (prompt: string) => route(prompt));
  const ttsAlign = vi.fn().mockResolvedValue(audio);
  const session = startSession({ film: null, irSection: { markdown: "Arrays" }, provider: { complete }, ttsAlign });
  expect((await session.next()).value).toMatchObject({ type: "scene", wavPath: audio.wavPath });
  expect(ttsAlign).toHaveBeenCalledWith([say, say, say], expect.objectContaining({ sceneId: "scene-1", signal: expect.any(AbortSignal) }));
  await session.return();
  expect(invoke).not.toHaveBeenCalled();
});

it("forwards cancellation without starting real work", async () => {
  const controller = new AbortController();
  controller.abort();
  const session = startSession({ film: null, irSection: { markdown: "Arrays" }, signal: controller.signal });
  await expect(session.next()).rejects.toMatchObject({ name: "AbortError" });
  expect(session.status()).toBe("aborted");
  expect(invoke).not.toHaveBeenCalled();
});

it("rejects an empty section before starting work", () => {
  expect(() => startSession({ film: null, irSection: { markdown: "  " } })).toThrow(/section/i);
  expect(invoke).not.toHaveBeenCalled();
});

it("offers section figures to the model as asset-protocol sources", async () => {
  const complete = vi.fn(async (prompt: string) => route(prompt));
  const session = startSession({ film: null, irSection: { markdown: "Arrays", figures: [{ id: "figure-1", caption: "An array", image_path: "/img/a.png" }] },
    provider: { complete }, ttsAlign: vi.fn().mockResolvedValue(audio) });
  await session.next();
  await session.return();
  expect(complete.mock.calls.map(c => c[0]).find(p => p.includes("motion designer"))).toContain("asset:///img/a.png");
});
