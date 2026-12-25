import { newId, sourceFor, type JsonStore, type Source } from './store';
import type { VideoBundle } from './videos';
import { colorCourses, type CourseColor } from './courseColors';

/** Outlines saved before this are tidied once more (sidecar `outline.py`). */
export const OUTLINE_VERSION = 2;
export const isOfficeSource = (path: string) => /\.(pptx|docx)$/i.test(path);
export const isSourceFile = (path: string) => /\.(pdf|pptx|docx)$/i.test(path);
export type LibrarySource = Source & { folderId?: string | null; thumbnailUrl?: string; pageCount?: number; relinkedPath?: string };
/** A folder without parentId is a course; a course holds folders one level deep (parentId = the course). */
export type LibraryFolder = { id: string; name: string; emoji: string; color?: CourseColor; openedAt: number; pinned?: boolean; hidden?: boolean; parentId?: string | null };
export type Library = { folders: LibraryFolder[]; sources: LibrarySource[] };
export const emptyLibrary = (): Library => ({ folders: [], sources: [] });
export const readLibrary = async (store: JsonStore): Promise<Library> => {
  const saved = await store.read<Partial<Library>>('library');
  return { folders: colorCourses(Array.isArray(saved?.folders) ? saved.folders : []), sources: Array.isArray(saved?.sources) ? saved.sources : [] };
};
export const saveLibrary = (store: JsonStore, library: Library) => store.write('library', library);
export function addFolder(library: Library, name: string, emoji = '📚', parentId: string | null = null, color?: CourseColor): Library {
  if (!name.trim()) throw new Error(parentId ? 'Give the folder a name.' : 'Give the course a name.');
  if (parentId && !library.folders.some(f => f.id === parentId && !f.parentId)) throw new Error('That course no longer exists.');
  return { ...library, folders: [...library.folders, { id: newId('f'), name: name.trim(), emoji, openedAt: Date.now(), ...(color ? { color } : {}), ...(parentId ? { parentId } : {}) }] };
}
/** Deleting a course also deletes its folders; their PDFs go to Home. A folder's PDFs go up to its course. */
export function deleteFolder(library: Library, id: string): Library {
  const gone = library.folders.find(f => f.id === id);
  const removed = new Set([id, ...library.folders.filter(f => f.parentId === id).map(f => f.id)]);
  const target = gone?.parentId ?? null;
  return { folders: library.folders.filter(f => !removed.has(f.id)), sources: library.sources.map(s => s.folderId && removed.has(s.folderId) ? { ...s, folderId: target } : s) };
}
/** The course a folder id belongs to (itself for a course). */
export const courseOf = (library: Pick<Library, 'folders'>, id?: string | null) => {
  const folder = library.folders.find(f => f.id === id);
  return folder?.parentId ? library.folders.find(f => f.id === folder.parentId) : folder;
};
/** Folder ids inside a course or folder, itself included. */
export const scopeOf = (library: Pick<Library, 'folders'>, id: string) => new Set([id, ...library.folders.filter(f => f.parentId === id).map(f => f.id)]);
export function moveSource(library: Library, id: string, folderId: string | null): Library {
  if (folderId && !library.folders.some(f => f.id === folderId)) throw new Error('Folder no longer exists.');
  return { ...library, sources: library.sources.map(s => s.id === id ? { ...s, folderId } : s) };
}
/** Removes the source from the library only; the file on disk is never touched. */
export const removeSource = (library: Library, id: string): Library => ({ ...library, sources: library.sources.filter(s => s.id !== id) });
export function addSource(library: Library, path: string, folderId?: string | null): Library {
  const source = sourceFor(path), existing = library.sources.find(s => s.id === source.id || s.relinkedPath === path);
  if (existing) return folderId === undefined ? library : moveSource(library, existing.id, folderId);
  if (folderId && !library.folders.some(f => f.id === folderId)) throw new Error('Folder no longer exists.');
  return { ...library, sources: [...library.sources, { ...source, folderId }] };
}
/** Only the bundle store can supply playable recents; a started generation is never a video. */
export const recentVideos = (videos: VideoBundle[], paths?: Set<string>) => videos.filter(v => v.scenes.length && (!paths || paths.has(v.source.pdfPath))).sort((a, b) => b.createdAt - a.createdAt);
