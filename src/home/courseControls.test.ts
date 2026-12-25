import { expect, it } from 'vitest';
import { editCourse, hiddenSourcePaths, pinnedFirst } from './courseControls';
import { sourceFor } from '@/storage/store';

it('edits one course and leaves everything else alone', () => {
  const book = { ...sourceFor('/book.pdf'), folderId: 'folder' };
  const legacy = { id: 'a', emoji: '📚', name: 'Course A', openedAt: 0 };
  const course = { id: 'b', emoji: 'pen', name: 'Course B', openedAt: 1 };
  const folder = { id: 'folder', emoji: '', name: 'Folder', openedAt: 0, parentId: 'b' };
  const library = { folders: [legacy, course, folder], sources: [book] };
  const saved = editCourse(library, 'b', { name: '  Biology  ', emoji: 'cell', pinned: true, hidden: true });
  expect(saved).toEqual({ folders: [legacy, { ...course, name: 'Biology', emoji: 'cell', pinned: true, hidden: true }, folder], sources: [book] });
  expect(hiddenSourcePaths(saved)).toEqual(new Set(['/book.pdf']));
  expect(saved.folders.filter(f => !f.parentId).sort(pinnedFirst).map(f => f.id)).toEqual(['b', 'a']);
  expect(hiddenSourcePaths(editCourse(saved, 'b', { hidden: false })).size).toBe(0);
  expect(() => editCourse(library, 'b', { name: ' ' })).toThrow('Give the course a name.');
});
