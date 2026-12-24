// Small JSON documents in the app data dir: cached IRs, Q&A threads, checkpoint results.
// Rust side: store_read / store_write / store_delete over <appData>/store/<name>.json.
import { invoke } from "@tauri-apps/api/core";
import type { IR } from "../home/api";

/** A PDF the user opened. `id` is derived from the path, so the same file reuses its cached IR and figures. */
export type Source = { id: string; name: string; pdfPath: string };

export type Message = { role: "user" | "tutor"; text: string; at: number };
/** One question thread, pinned to a moment in a video. */
export type Thread = { id: string; videoId: string; t: number; sceneId?: string; title: string; messages: Message[] };

export type JsonStore = {
  read<T>(name: string): Promise<T | null>;
  write(name: string, value: unknown): Promise<void>;
  remove(name: string): Promise<void>;
};

const turns = new WeakMap<object, Map<string, Promise<unknown>>>();
/** Run `work` once everything asked for earlier under the same owner and key has ended. */
export function inTurn<T>(owner: object, key: string, work: () => Promise<T>): Promise<T> {
  let mine = turns.get(owner);
  if (!mine) turns.set(owner, mine = new Map());
  const run = (mine.get(key) ?? Promise.resolve()).then(() => work());
  const ended = run.then(() => {}, () => {});
  mine.set(key, ended);
  void ended.then(() => { if (mine.get(key) === ended) mine.delete(key); });
  return run;
}

// Rust reads and writes on several threads, so the calls for one document are sent one after the other.
const disk = {};
export const tauriJsonStore: JsonStore = {
  read: <T>(name: string) => inTurn(disk, name, () => invoke<T | null>("store_read", { name })),
  write: (name, value) => inTurn(disk, name, () => invoke("store_write", { name, value })),
  remove: name => inTurn(disk, name, () => invoke("store_delete", { name })),
};

/** Change part of a document. Everything that reads one to write it back goes through here, so no change is lost. */
export const update = <T>(store: JsonStore, name: string, change: (now: T | null) => T): Promise<T> =>
  inTurn(store, name, async () => {
    const next = change(await store.read<T>(name));
    await store.write(name, next);
    return next;
  });

export function memoryJsonStore(seed: Record<string, unknown> = {}): JsonStore & { data: Map<string, unknown> } {
  const data = new Map(Object.entries(seed));
  return {
    data,
    async read<T>(name: string) { return data.has(name) ? structuredClone(data.get(name)) as T : null; },
    async write(name, value) { data.set(name, structuredClone(value)); },
    async remove(name) { data.delete(name); },
  };
}

export const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** Stable, filename-safe id for a PDF path (FNV-1a), so a re-opened file hits its IR cache. */
export function sourceFor(pdfPath: string): Source {
  let h = 2166136261;
  for (let i = 0; i < pdfPath.length; i++) h = Math.imul(h ^ pdfPath.charCodeAt(i), 16777619) >>> 0;
  return { id: `src${h.toString(36)}`, name: pdfPath.split(/[\\/]/).pop() ?? pdfPath, pdfPath };
}

/** Ingest is slow (Docling); an IR is parsed once per source and reused. */
export const irCache = (s: JsonStore) => ({
  get: (sourceId: string) => s.read<IR>(`ir-${sourceId}`),
  set: (sourceId: string, ir: IR) => s.write(`ir-${sourceId}`, ir),
  remove: (sourceId: string) => s.remove(`ir-${sourceId}`),
});

export const threads = (s: JsonStore) => ({
  list: async (videoId: string) => (await s.read<Thread[]>(`threads-${videoId}`)) ?? [],
  /** Put one thread first, leaving the others as they are on disk by now. */
  put: (videoId: string, thread: Thread) => update<Thread[]>(s, `threads-${videoId}`, all => [thread, ...(all ?? []).filter(t => t.id !== thread.id)]),
});
