import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { pdfInfo } from './api';
import { plainError } from '@/plainError';
import type { Library, LibrarySource } from '@/storage/library';

export type PdfFailure = { reason: string; missing: boolean };
export function pdfFailure(error: unknown, fallback = "Couldn't read this PDF."): PdfFailure {
  const detail = error instanceof Error ? error.message : String(error);
  const missing = /ENOENT|No such file|FileNotFoundError|(?:os error|Errno)\s*2\b|cannot find the (?:file|path) specified/i.test(detail)
    && !/PDFium library not found|sidecar did not start/i.test(detail);
  return { reason: plainError(error, fallback), missing };
}

const RETRY = 'tangent:pdf-retry';
/** Every view of this PDF that failed loads it again. */
export const retryPdf = (path: string) => { window.dispatchEvent(new CustomEvent(RETRY, { detail: path })); };
export function useRetryPdf(path: string, failed: boolean, retry: () => void) {
  const latest = useRef(retry);
  latest.current = retry;
  useEffect(() => {
    if (!failed) return;
    const again = (e: Event) => { if ((e as CustomEvent<string>).detail === path) latest.current(); };
    window.addEventListener(RETRY, again);
    return () => window.removeEventListener(RETRY, again);
  }, [path, failed]);
}

/** Pick and validate first. Only save after the page count matches or an unavailable comparison is confirmed. */
type RelinkComplete = { kind: 'relinked' } | { kind: 'error'; reason: string };
export type PdfRelinkResult = RelinkComplete | { kind: 'cancelled' } | { kind: 'mismatch'; reason: string }
  | { kind: 'unverified'; reason: string; confirm: () => Promise<RelinkComplete> };
export type FindPdf = (pdfPath: string, onRelink?: () => void) => Promise<PdfRelinkResult>;
export const PdfRelinkContext = createContext<FindPdf | undefined>(undefined);

export function pdfRelinkActions(update: (change: (library: Library) => Library) => Promise<void>, store: () => Library) {
  const findFile: FindPdf = async (pdfPath, onRelink) => {
    const source = store().sources.find(s => s.pdfPath === pdfPath);
    if (!source) return { kind: 'error', reason: 'This source is no longer in the library.' };
    try {
      const path = await open({ multiple: false, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
      if (typeof path !== 'string') return { kind: 'cancelled' };
      const sameSource = (current: LibrarySource) => current.id === source.id;
      const currentError = (library: Library) => {
        const current = library.sources.find(sameSource);
        if (!current || current.relinkedPath !== source.relinkedPath) return 'The source changed. Open it and try again.';
        if (library.sources.some(s => !sameSource(s) && (s.pdfPath === path || s.relinkedPath === path))) return 'That PDF is already in the library.';
      };
      const before = currentError(store());
      if (before) return { kind: 'error', reason: before };
      const { pages } = await pdfInfo(path, true);
      if (!Number.isInteger(pages) || pages < 1) throw new Error('No PDF pages');
      if (source.pageCount && pages !== source.pageCount) {
        return { kind: 'mismatch', reason: `This PDF has ${pages} pages. The original had ${source.pageCount}.` };
      }
      const save = async (): Promise<RelinkComplete> => {
        let changed: string | undefined;
        try {
          await update(library => {
            changed = currentError(library);
            if (changed) throw new Error(changed);
            return { ...library, sources: library.sources.map(s => sameSource(s) ? { ...s, relinkedPath: path, pageCount: pages } : s) };
          });
        } catch (error) { return { kind: 'error', reason: changed ?? plainError(error, "Couldn't save the link to this PDF.") }; }
        onRelink?.();
        retryPdf(pdfPath);
        return { kind: 'relinked' };
      };
      if (!source.pageCount) return { kind: 'unverified', reason: "Tangent couldn't check that this is the same PDF.", confirm: save };
      return save();
    } catch (error) {
      return { kind: 'error', reason: plainError(error, "Couldn't open this PDF.") };
    }
  };
  return { findFile };
}

/** Bind the library's relink action to a PDF and its retry action. */
export function useFindPdf(path: string, retry?: () => void) {
  const find = useContext(PdfRelinkContext);
  return find ? () => find(path, retry) : undefined;
}

export function usePdfDocument(path: string, savedCount?: number) {
  const [state, setState] = useState<{ count?: number; failure?: PdfFailure }>({});
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (savedCount && !attempt) return;
    let live = true;
    setState({});
    void pdfInfo(path).then(info => {
      if (!Number.isInteger(info.pages) || info.pages < 1) throw new Error('No PDF pages');
      if (live) setState({ count: info.pages });
    }).catch(error => { if (live) setState({ failure: pdfFailure(error) }); });
    return () => { live = false; };
  }, [path, savedCount, attempt]);
  const reload = () => retry(n => n + 1);
  useRetryPdf(path, !!state.failure, reload);
  const findFile = useFindPdf(path);
  return { count: state.count ?? (!attempt ? savedCount : undefined), failure: state.failure, retry: reload, findFile };
}
