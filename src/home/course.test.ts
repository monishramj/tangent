import { expect, it } from 'vitest';
import { searchCourse } from './course';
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
