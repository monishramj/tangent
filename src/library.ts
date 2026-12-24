// Parse a source once (cached IR, figures in app data), with honest progress.
import { enrichFormulas, figuresDir, ingestPdf, pdfInfo, repairSections, type IR, type PendingFormula } from "./home/api";
import { transcribePhoto, transcribePdf, isPhotoSource } from "./gen/transcribe";
import { readFormulas } from "./gen/formulas";
import { listen } from "@tauri-apps/api/event";
import { isOfficeSource, OUTLINE_VERSION } from "./storage/library";
import { inTurn, irCache, sourceFor, tauriJsonStore, type JsonStore } from "./storage/store";
import { Blocked, steadily } from "./llm/steady";

/** fraction is undefined until the sidecar reports its actual page count. */
export type LoadProgress = { fraction?: number; label: string };

export const cachedIr = (pdfPath: string, store: JsonStore = tauriJsonStore) => irCache(store).get(sourceFor(pdfPath).id).catch(() => null);

export async function hasCachedIr(pdfPath: string, store: JsonStore = tauriJsonStore): Promise<boolean> {
  return Boolean(await irCache(store).get(sourceFor(pdfPath).id).catch(() => null));
}

/** The user chose "Read with Claude" for this scanned PDF: loadIr transcribes pages instead of running Docling. */
const transcribeKey = (pdfPath: string) => `transcribe-${sourceFor(pdfPath).id}`;
const wantsTranscription = async (pdfPath: string, store: JsonStore) => !!(await store.read<boolean>(transcribeKey(pdfPath)).catch(() => null));
export async function chooseTranscription(pdfPath: string, store: JsonStore = tauriJsonStore) {
  await store.write(transcribeKey(pdfPath), true);
  await irCache(store).remove(sourceFor(pdfPath).id);
}

/** Cached IR, else Docling ingest with completed-page progress. */
export async function loadIr(pdfPath: string, onProgress?: (p: LoadProgress) => void, store: JsonStore = tauriJsonStore, signal?: AbortSignal): Promise<IR> {
  const source = sourceFor(pdfPath);
  const cached = await irCache(store).get(source.id).catch(() => null);
  // A file removed while it was being read must not come back into the cache.
  const keep = async (ir: IR) => { signal?.throwIfAborted(); await irCache(store).set(source.id, ir); return ir; };
  if (cached) {
    if ((cached.outline_version ?? 0) >= OUTLINE_VERSION) return cached;
    // A running dev sidecar may still use the old handlers; retry the upgrade on next open.
    const repaired = await repairSections(cached, pdfPath).catch(() => cached);
    return repaired === cached ? cached : keep(repaired);
  }
  if (isPhotoSource(pdfPath)) {
    onProgress?.({ label: "Transcribing photo" });
    return keep(await transcribePhoto(pdfPath));
  }
  if (await wantsTranscription(pdfPath, store)) {
    const { pages } = await pdfInfo(pdfPath);
    return keep(await transcribePdf(pdfPath, pages, (done, total) => { signal?.throwIfAborted(); onProgress?.({ fraction: done / total, label: `Reading handwriting, page ${Math.min(done + 1, total)} of ${total}` }); }));
  }
  onProgress?.({ label: isOfficeSource(pdfPath) ? "Reading document" : "Reading PDF" });
  const unlisten = await listen<{ path: string; progress: { completed: number; total: number; paused: boolean; video?: boolean } }>("ingest-progress", ({ payload }) => {
    if (payload.path !== pdfPath) return;
    const { completed, total, paused, video } = payload.progress;
    onProgress?.({ fraction: total ? completed / total : undefined,
      label: video ? `Waiting for your video, ${completed} of ${total} pages` : paused ? `Paused to cool down, ${completed} of ${total} pages` : completed === total ? "Organizing sections" : `Read ${completed} of ${total} pages` });
  });
  try {
    const dir = await figuresDir(source.id).catch(() => undefined);
    const ir = await ingestPdf(pdfPath, dir, signal);
    onProgress?.({ fraction: 1, label: "Done" });
    return await keep(ir);
  } finally { unlisten(); }
}

const FORMULA_TOKEN = /⟨formula (\d+)⟩/g;

/** Undecoded formulas inside the given sections (and their subsections): what is still to be read. */
export function pendingIn(ir: IR, ids: string[]): number {
  return pendingIds(ir, ids).size;
}

function pendingIds(ir: IR, ids: string[]): Set<string> {
  const want = new Set(ids), found = new Set<string>();
  const walk = (nodes: IR["sections"], inside: boolean) => nodes.forEach(n => {
    const here = inside || want.has(n.id);
    if (here) for (const m of JSON.stringify({ ...n, children: [] }).matchAll(FORMULA_TOKEN)) if (ir.formulas?.[m[1]]) found.add(m[1]);
    walk(n.children, here);
  });
  walk(ir.sections, false);
  return found;
}

// ponytail: formulas on more pages than this (a whole book) keep the text layer; raise it if long picks need better maths.
const MAX_FORMULA_PAGES = 24;
const PAGES_AT_ONCE = 8;

type FormulaJob = {
  controller: AbortController;
  promise: Promise<IR>;
  subscribers: Set<{ onDecode?: (count: number) => void }>;
};
const formulaQueues = new WeakMap<JsonStore, Map<string, { tail: Promise<unknown>; jobs: Map<string, FormulaJob> }>>();

/** Formulas are read only for the sections a video is made from, from the page pictures, by the chosen AI.
 * Starts from the cached IR (it holds earlier videos' formulas), saves the result back, and a page that fails
 * uses the PDF text layer so a token never reaches the script. */
export function withFormulas(pdfPath: string, ir: IR, ids: string[], store: JsonStore = tauriJsonStore, onDecode?: (count: number) => void, signal?: AbortSignal): Promise<IR> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  let queues = formulaQueues.get(store);
  if (!queues) formulaQueues.set(store, queues = new Map());
  const id = sourceFor(pdfPath).id;
  let queue = queues.get(id);
  if (!queue) queues.set(id, queue = { tail: Promise.resolve(), jobs: new Map() });
  const { jobs } = queue;
  const key = JSON.stringify([...new Set(ids)].sort());
  let job = jobs.get(key);
  if (!job || job.controller.signal.aborted) {
    const controller = new AbortController();
    const subscribers: FormulaJob["subscribers"] = new Set();
    const report = (count: number) => subscribers.forEach(subscriber => subscriber.onDecode?.(count));
    const run = () => decodeFormulas(pdfPath, ir, ids, store, id, report, controller.signal);
    const promise = queue.tail.then(run, run).finally(() => {
      if (jobs.get(key)?.controller === controller) jobs.delete(key);
      if (!jobs.size) queues.delete(id);
    });
    queue.tail = promise;
    jobs.set(key, job = { controller, subscribers, promise });
  }
  const { controller, promise, subscribers } = job;
  const subscriber = { onDecode };
  subscribers.add(subscriber);
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const abort = () => {
      subscribers.delete(subscriber);
      if (!subscribers.size) controller.abort();
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    const unsubscribe = () => signal.removeEventListener("abort", abort);
    void promise.then(
      result => { unsubscribe(); resolve(result); },
      error => { unsubscribe(); reject(error); },
    );
  });
}

async function decodeFormulas(pdfPath: string, ir: IR, ids: string[], store: JsonStore, id: string, onDecode: (count: number) => void, signal: AbortSignal): Promise<IR> {
  signal.throwIfAborted();
  const cache = irCache(store);
  const before = await cache.get(id).catch(() => null), latest = before ?? ir;
  signal.throwIfAborted();
  const pending = latest.formulas ?? {};
  if (!Object.keys(pending).length) return latest;
  const byPage = new Map<number, Record<string, PendingFormula>>();
  for (const n of pendingIds(latest, ids)) {
    const formula = pending[n];
    if (formula.page >= 1) byPage.set(formula.page, { ...byPage.get(formula.page), [n]: formula });
  }
  const pages = [...byPage.keys()].sort((a, b) => a - b);
  if (pages.length > MAX_FORMULA_PAGES) pages.length = 0;
  let left = pages.length ? pendingIn(latest, ids) : 0, next = 0;
  onDecode(left);
  const latex: Record<string, string> = {};
  let blocked: Blocked | undefined;
  await Promise.all(Array.from({ length: PAGES_AT_ONCE }, async () => {
    while (next < pages.length && !signal.aborted && !blocked) {
      const page = pages[next++], formulas = byPage.get(page)!;
      try { Object.assign(latex, await steadily(() => readFormulas(pdfPath, page, formulas, signal), signal)); }
      catch (e) { if (e instanceof Blocked) blocked = e; /* anything else: the text layer stands in below */ }
      left -= Object.keys(formulas).length;
      if (!signal.aborted) onDecode(left);
    }
  }));
  signal.throwIfAborted();
  let current = latest;
  if (Object.keys(latex).length) {
    current = await enrichFormulas(latest, latex, signal).catch(() => latest);
    // Kept even if this video was left, but not over a file that was removed or read again meanwhile.
    if (current !== latest) await inTurn(store, `ir-${id}`, async () => {
      const now = await cache.get(id);
      if (JSON.stringify(now?.formulas) === JSON.stringify(before?.formulas)) await cache.set(id, current);
    }).catch(() => {});
    signal.throwIfAborted();
  }
  if (blocked) throw blocked;
  if (!pendingIn(current, ids)) return current;
  const rest = current.formulas ?? {};
  const fill = (_: string, n: string) => rest[n]?.orig ? JSON.stringify(`$$${rest[n].orig}$$`).slice(1, -1) : "";
  return { ...current, sections: JSON.parse(JSON.stringify(current.sections).replace(FORMULA_TOKEN, fill)) };
}
