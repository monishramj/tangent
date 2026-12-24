import { expect, it, vi } from "vitest";
import { memoryJsonStore, tauriJsonStore, threads, update, type Thread } from "./store";
import { results } from "../player/CheckpointCard";
import { readLibrary } from "./library";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), convertFileSrc: (p: string) => p }));
import { invoke } from "@tauri-apps/api/core";

/** A store as slow as a disk: every call takes a turn of its own. */
const slow = () => {
  const s = memoryJsonStore(), { read, write } = s;
  const wait = () => new Promise(r => setTimeout(r, 1));
  s.read = async name => { await wait(); return read(name) as never; };
  s.write = async (name, value) => { await wait(); return write(name, value); };
  return s;
};

it("two changes to one document at the same moment both survive", async () => {
  const s = slow();
  await Promise.all([1, 2, 3].map(n => update<number[]>(s, "list", all => [...(all ?? []), n])));
  expect(s.data.get("list")).toEqual([1, 2, 3]);
  const answer = { response: "x", correct: true, at: 1 };
  await Promise.all([results(s).put("v", "a", answer), results(s).put("v", "b", answer)]);
  expect(Object.keys(s.data.get("checks-v") as object)).toEqual(["a", "b"]);
  const thread = (id: string, title = id): Thread => ({ id, title, videoId: "v", t: 0, messages: [] });
  await Promise.all([threads(s).put("v", thread("a")), threads(s).put("v", thread("b")), threads(s).put("v", thread("a", "answered"))]);
  expect((s.data.get("threads-v") as Thread[]).map(t => t.title)).toEqual(["answered", "b"]);
});

it("a change that fails does not block the next one", async () => {
  const s = slow();
  await expect(update(s, "x", () => { throw new Error("no"); })).rejects.toThrow("no");
  await update(s, "x", () => 1);
  expect(s.data.get("x")).toBe(1);
});

it("sends the calls for one document to the disk one after the other", async () => {
  const order: string[] = [], finish: (() => void)[] = [];
  vi.mocked(invoke).mockImplementation((cmd, args) => { order.push(`${cmd} ${(args as { name: string }).name}`); return new Promise<void>(r => finish.push(r)) as never; });
  const first = tauriJsonStore.write("a", 1), second = tauriJsonStore.write("a", 2);
  void tauriJsonStore.write("b", 1);
  await vi.waitFor(() => expect(order).toEqual(["store_write a", "store_write b"]));
  finish[0](); await first;
  await vi.waitFor(() => expect(order).toHaveLength(3));
  finish[2](); await second;
});

it("a library of the wrong shape opens as an empty one", async () => {
  expect(await readLibrary(memoryJsonStore({ library: { folders: "x" } }))).toEqual({ folders: [], sources: [] });
});
