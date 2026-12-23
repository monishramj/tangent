import { expect, it } from 'vitest';
import { addFolder, addSource, courseOf, deleteFolder, emptyLibrary, scopeOf, moveSource, readLibrary, recentVideos, saveLibrary } from './library';
import { memoryJsonStore, sourceFor } from './store';
import type { VideoBundle } from './videos';

it('persists folders, stable sources and moves; deleting a folder keeps sources', async () => {
  const store = memoryJsonStore();
  let library = addFolder(emptyLibrary(), ' CS 251 ', '🌳');
  const id = library.folders[0].id;
  library = addSource(library, '/book.pdf', id);
  library = addSource(library, '/book.pdf');
  expect(library.sources).toHaveLength(1);
  expect(library.sources[0].folderId).toBe(id);
  library = moveSource(library, sourceFor('/book.pdf').id, null);
  expect(library.sources[0].folderId).toBeNull();
  library = moveSource(library, library.sources[0].id, id);
  await saveLibrary(store, deleteFolder(library, id));
  expect(await readLibrary(store)).toEqual({ folders: [], sources: [{ ...sourceFor('/book.pdf'), folderId: null }] });
  expect(() => moveSource(library, library.sources[0].id, 'missing')).toThrow();
  expect(() => addFolder(library, ' ')).toThrow();
});
it('recents contain saved scenes only, newest first, scoped to source paths', () => {
  const video = (id: string, time: number, path: string, scenes: unknown[] = [{}]) => ({ id, createdAt: time, source: { pdfPath: path }, scenes }) as VideoBundle;
  const videos = [video('old', 1, '/a.pdf'), video('new', 3, '/b.pdf'), video('empty', 4, '/a.pdf', [])];
  expect(recentVideos(videos).map(v => v.id)).toEqual(['new', 'old']);
  expect(recentVideos(videos, new Set(['/a.pdf'])).map(v => v.id)).toEqual(['old']);
});
it('courses hold one level of folders; deleting cascades PDFs to the right place', () => {
  let library = addFolder(emptyLibrary(), 'STAT 350');
  const course = library.folders[0].id;
  library = addFolder(library, 'Unit 1', '', course);
  const unit = library.folders[1].id;
  expect(() => addFolder(library, 'Too deep', '', unit)).toThrow();
  library = addSource(addSource(addSource(library, '/a.pdf', unit), '/b.pdf', course), '/c.pdf');
  expect(courseOf(library, unit)?.id).toBe(course);
  expect([...scopeOf(library, course)]).toEqual([course, unit]);
  const folderGone = deleteFolder(library, unit);
  expect(folderGone.sources.map(s => s.folderId)).toEqual([course, course, undefined]);
  const courseGone = deleteFolder(library, course);
  expect(courseGone.folders).toEqual([]);
  expect(courseGone.sources.map(s => s.folderId ?? null)).toEqual([null, null, null]);
});
