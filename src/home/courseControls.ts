import { courseOf, type Library, type LibraryFolder } from '@/storage/library';

export type CourseEdit = Partial<Pick<LibraryFolder, 'name' | 'emoji' | 'color' | 'pinned' | 'hidden'>>;
/** One change to a course: its name, its drawing (saved in `emoji`), its colour, pinned or hidden. */
export function editCourse(library: Library, id: string, { name, ...edit }: CourseEdit): Library {
  if (name !== undefined && !name.trim()) throw new Error('Give the course a name.');
  return { ...library, folders: library.folders.map(f => f.id === id && !f.parentId ? { ...f, ...edit, ...(name !== undefined && { name: name.trim() }) } : f) };
}

export const pinnedFirst = (a: Pick<LibraryFolder, 'pinned'>, b: Pick<LibraryFolder, 'pinned'>) => Number(!!b.pinned) - Number(!!a.pinned);

export function hiddenSourcePaths(library: Library) {
  return new Set(library.sources.filter(s => courseOf(library, s.folderId)?.hidden).map(s => s.pdfPath));
}
