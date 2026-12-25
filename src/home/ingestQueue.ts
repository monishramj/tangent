import { isPhotoSource } from "../gen/transcribe";
import { cachedIr, loadIr, type LoadProgress } from '../library';
import { listSections, pdfPreview, type IR, type SectionRef } from './api';
import { pdfFailure, type PdfFailure } from './pdfRecovery';
import { sectionTitles } from './sectionTitles';
import { isOfficeSource, OUTLINE_VERSION } from '../storage/library';
import { sourceFor, type JsonStore } from '../storage/store';
import type { LLMProvider } from '../llm/provider';
import type { LibrarySource } from '../storage/library';

export type IngestItem<T> = {
  path: string; status: 'queued' | 'reading' | 'tidying' | 'preview' | 'done' | 'failed';
  value?: T; progress?: LoadProgress; error?: string; warning?: string; failure?: PdfFailure; previewFailure?: PdfFailure; result: Promise<T>;
};

/** One worker, including reads requested by opening an existing source.
 * `warn` records a soft, non-blocking issue (e.g. missing preview, untidied titles): the
 * item still finishes `done` and shows a muted note. Only a thrown error marks it `failed`. */
export function ingestQueue<T>(read: (path: string, report: (progress: LoadProgress) => void, stage: (status: 'tidying' | 'preview', value: T) => void, warn: (message: string, failure?: PdfFailure) => void, signal: AbortSignal) => Promise<T>) {
  let items: IngestItem<T>[] = [];
  let running = false, reading: { item: IngestItem<T>; controller: AbortController } | undefined;
  const listeners = new Set<() => void>();
  const pending: { item: IngestItem<T>; resolve: (value: T) => void; reject: (error: unknown) => void }[] = [];
  const publish = () => { items = [...items]; listeners.forEach(fn => fn()); };
  const drain = async () => {
    if (running) return;
    running = true;
    try {
      while (pending.length) {
        const { item, resolve, reject } = pending.shift()!;
        const controller = new AbortController();
        reading = { item, controller };
        item.status = 'reading'; publish();
        try {
          const value = await read(item.path, progress => { item.progress = progress; publish(); }, (status, value) => { item.status = status; item.value = value; publish(); }, (message, failure) => { item.warning = message; item.previewFailure = failure; publish(); }, controller.signal);
          controller.signal.throwIfAborted();
          item.value = value; item.status = 'done'; resolve(value);
        } catch (error) {
          item.status = 'failed'; item.error = String(error); item.failure = pdfFailure(error, "Couldn't read this file."); reject(error);
        }
        publish();
      }
    } finally { running = false; }
  };
  /** retry re-reads a failed/warned item; 'force' re-reads a finished one too (e.g. Read with Claude). */
  const enqueue = (path: string, retry: boolean | 'force' = false) => {
    const existing = items.find(item => item.path === path);
    if (existing && retry !== 'force' && !(retry && (existing.status === 'failed' || existing.warning))) return existing;
    if (existing && retry === 'force' && isPreparingStatus(existing.status)) return existing;
    let resolve!: (value: T) => void, reject!: (error: unknown) => void;
    const result = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
    // Background imports may have no source view awaiting their result.
    void result.catch(() => {});
    const item: IngestItem<T> = { path, status: 'queued', value: existing?.value, result };
    items = [...items.filter(item => item.path !== path), item];
    pending.push({ item, resolve, reject }); publish();
    void Promise.resolve().then(drain);
    return item;
  };
  /** The file left the library: drop its place in the line, or end its reading. */
  const remove = (path: string) => {
    items = items.filter(item => item.path !== path);
    for (const waiting of pending.filter(p => p.item.path === path)) { pending.splice(pending.indexOf(waiting), 1); waiting.reject(new Error('Removed')); }
    if (reading?.item.path === path) reading.controller.abort();
    publish();
  };
  const restore = (path: string, value: T, warning?: string) => {
    if (!items.some(item => item.path === path)) { items = [...items, { path, status: 'done', value, warning, result: Promise.resolve(value) }]; publish(); }
  };
  return { enqueue, remove, restore, snapshot: () => items, subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; } };
}

export type PreparedSource = { ir: IR; sections: SectionRef[] };

/** Every expensive stage stays inside the same FIFO, including explicit retries. */
export function sourceQueue(store: JsonStore, provider: LLMProvider, savePreview: (path: string, preview: Awaited<ReturnType<typeof pdfPreview>>) => Promise<void>) {
  const queue = ingestQueue<PreparedSource>(async (path, report, stage, warn, signal) => {
    // Only a failed ingest (loadIr) marks the source Failed; a missing preview or
    // untidied titles are usable (sections/IR exist), so they warn instead of throwing.
    const ir = await loadIr(path, report, store, signal);
    const sections = await listSections(ir);
    signal.throwIfAborted();
    stage('tidying', { ir, sections });
    const cleaned = await sectionTitles(sourceFor(path).id, sections, ir, store, provider, true);
    signal.throwIfAborted();
    const value = { ir, sections: cleaned.sections };
    stage('preview', value);
    const source = sources.get(path);
    if (!isOfficeSource(path) && !isPhotoSource(path) && (!source?.thumbnailUrl || !source.pageCount)) {
      try {
        const preview = await pdfPreview(path);
        if (!preview.pages) throw new Error('No PDF pages');
        if (!preview.thumbnailUrl) warn('No preview', pdfFailure(new Error('No thumbnail'), "Couldn't make the PDF preview."));
        await savePreview(path, preview);
        sources.set(path, { ...sourceFor(path), ...source, thumbnailUrl: preview.thumbnailUrl, pageCount: preview.pages });
      } catch (error) {
        warn('No preview', pdfFailure(error, "Couldn't make the PDF preview."));
      }
    }
    if (cleaned.incomplete) warn('Some titles not tidied');
    return value;
  });
  const sources = new Map<string, LibrarySource>();
  return { ...queue, retry: (path: string) => queue.enqueue(path, true),
    // Startup only reads caches here (no LLM, no preview fetch), so a source is Ready as
    // soon as its IR is cached; a missing preview or untidied titles are a quiet warning,
    // not a re-enqueue. Re-ingest only happens when the IR itself isn't cached.
    async restore(source: LibrarySource) {
      sources.set(source.pdfPath, source);
      let ir = await cachedIr(source.pdfPath, store);
      if (!ir?.outline_version) return;
      if (ir.outline_version < OUTLINE_VERSION) ir = await loadIr(source.pdfPath, undefined, store).catch(() => ir!);
      const sections = await listSections(ir);
      const cleaned = await sectionTitles(source.id, sections, ir, store);
      const warning = cleaned.incomplete ? 'Some titles not tidied' : !isOfficeSource(source.pdfPath) && !isPhotoSource(source.pdfPath) && (!source.thumbnailUrl || !source.pageCount) ? 'No preview' : undefined;
      queue.restore(source.pdfPath, { ir, sections: cleaned.sections }, warning);
    },
  };
}

export function preparationLabel(item: IngestItem<unknown>) {
  return item.status === 'queued' ? 'Queued' : item.status === 'reading' ? (item.progress && item.progress.fraction === undefined ? 'Reading' : `Reading ${Math.round((item.progress?.fraction ?? 0) * 100)}%`)
    : item.status === 'tidying' ? 'Tidying titles' : item.status === 'preview' ? 'Making preview' : item.status === 'done' ? 'Ready' : 'Failed';
}
const isPreparingStatus = (status: IngestItem<unknown>['status']) => status !== 'done' && status !== 'failed';
export const isPreparing = (item?: IngestItem<unknown>) => !!item && isPreparingStatus(item.status);
