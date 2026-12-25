import { afterEach, expect, it, vi } from 'vitest';
import { open } from '@tauri-apps/plugin-dialog';
import { pdfInfo } from './api';
import { pdfFailure, pdfRelinkActions } from './pdfRecovery';
import { addSource, type Library } from '@/storage/library';
import { sourceFor } from '@/storage/store';

vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }));
vi.mock('./api', () => ({ pdfInfo: vi.fn() }));
afterEach(() => vi.resetAllMocks());

it('relinks a matching PDF while keeping the source and document ids stable', async () => {
  const source = { ...sourceFor('/book.pdf'), pageCount: 20 };
  let library: Library = { folders: [], sources: [source] };
  const retry = vi.fn();
  const actions = pdfRelinkActions(async change => { library = change(library); }, () => library);
  vi.mocked(open).mockResolvedValue('/moved/book.pdf');
  vi.mocked(pdfInfo).mockResolvedValueOnce({ pages: 14 }).mockResolvedValueOnce({ pages: 20 });
  expect(await actions.findFile(source.pdfPath, retry)).toMatchObject({ kind: 'mismatch', reason: 'This PDF has 14 pages. The original had 20.' });
  expect(library.sources).toEqual([source]);
  expect(retry).not.toHaveBeenCalled();
  expect(await actions.findFile(source.pdfPath, retry)).toMatchObject({ kind: 'relinked' });
  expect(library.sources).toEqual([{ ...source, relinkedPath: '/moved/book.pdf' }]);
  expect(addSource(library, '/moved/book.pdf')).toBe(library);
  expect(retry).toHaveBeenCalledOnce();
});

it('requires confirmation if there is no stored page count', async () => {
  const source = sourceFor('/book.pdf');
  let library: Library = { folders: [], sources: [source] };
  vi.mocked(open).mockResolvedValue('/moved/book.pdf');
  vi.mocked(pdfInfo).mockResolvedValue({ pages: 20 });
  const actions = pdfRelinkActions(async change => { library = change(library); }, () => library);
  const choice = await actions.findFile(source.pdfPath);
  expect(choice.kind).toBe('unverified');
  expect(library.sources[0]).toBe(source);
  if (choice.kind === 'unverified') await choice.confirm();
  expect(library.sources[0]).toMatchObject({ id: source.id, pageCount: 20, relinkedPath: '/moved/book.pdf' });
});

it('distinguishes a missing source from an unreadable PDF or reader issue', () => {
  expect(pdfFailure('FileNotFoundError: /old.pdf')).toMatchObject({ missing: true });
  expect(pdfFailure('PDFium library not found')).toEqual({ reason: "Tangent's PDF reader couldn't start.", missing: false });
  expect(pdfFailure('PDFium could not open PDF (error 3)')).toMatchObject({ missing: false, reason: 'This PDF may be damaged or unreadable.' });
});
