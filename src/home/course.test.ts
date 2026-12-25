import { expect, it } from 'vitest';
import { courseMap, nextCourseItem, searchCourse } from './course';
import type { VideoBundle } from '../storage/videos';

it('finds course results by text across the three types, including nested files and already-made sections', () => {
  const source = { id: 'nested', name: 'Heaps.pdf', pdfPath: '/heaps.pdf', folderId: 'folder',
    sections: [{ id: 's', title: 'Heap properties', anchors: [], level: 1 }, { id: 'other', title: 'Graphs', anchors: [], level: 1 }] };
  const video: VideoBundle = { id: 'v', title: 'First lesson', scenes: [], createdAt: 0, complete: true,
    source: { pdfPath: source.pdfPath, sectionId: 's', sectionTitle: 'Heap properties' } };
  expect(searchCourse([source], [video], ' HEAP ')).toEqual({
    sources: [source], sections: [{ source, section: source.sections[0] }], videos: [video],
  });
  expect(searchCourse([source], [video], 'no match')).toEqual({ sources: [], sections: [], videos: [] });
});

it('follows book order and offers a section if the next topic has no video', () => {
  const source = { id: 'book', name: 'Book', pdfPath: '/book.pdf', sections: [
    { id: 'a', title: 'Alpha', anchors: [], level: 1 },
    { id: 'b', title: 'Beta', anchors: [], level: 1 },
  ] };
  const video = (id: string, sectionId: string): VideoBundle => ({ id, title: id, scenes: [], createdAt: 0, complete: true,
    source: { pdfPath: source.pdfPath, sectionId, sectionTitle: id } });
  const current = video('current', 'a'), next = video('next', 'b');
  expect(nextCourseItem(current, courseMap([source], [current]), [current])).toMatchObject({ kind: 'section', title: 'Beta' });
  expect(nextCourseItem(current, courseMap([source], [next, current]), [next, current])).toMatchObject({ kind: 'video', video: next });
  expect(nextCourseItem(next, courseMap([source], [next, current]), [next, current])).toBeUndefined();
});
