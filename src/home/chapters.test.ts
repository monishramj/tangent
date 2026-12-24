import { beforeEach, expect, it } from 'vitest';
import { saveWatchProgress } from '../storage/watchProgress';
import type { VideoBundle } from '../storage/videos';
import { courseMap } from './course';
import { buildTrail, countStops, currentStop, openAtFirst, picksOf, splitTitle } from './chapters';

const s = (id: string, title: string, level: number, page = 1) => ({ id, title, level, anchors: [{ page }] });
const book = { id: 'b', name: 'Calculus.pdf', pdfPath: '/calc.pdf', sections: [
  s('c', 'Calculus', 1), s('2', '2 Limits', 2, 10), s('2.1', '2.1 A preview', 3, 10), s('2.2', '2.2 The limit', 3, 14), s('2.2.1', 'One side', 4, 20),
  s('3', 'Chapter 3: Derivatives', 2, 30), s('3.1', '3.1 Defining it', 3, 30), s('3.2', '3.2 As a function', 3, 35), s('i', 'Index', 2, 90),
] };
const video = (id: string, sectionId: string, createdAt = 1) => ({ id, title: id, createdAt, complete: true, source: { pdfPath: '/calc.pdf', sectionId, sectionTitle: id }, scenes: [] }) as VideoBundle;
beforeEach(() => localStorage.clear());

it('reads chapters one level under a book heading and counts pages of everything inside a section', () => {
  const trail = buildTrail(courseMap([book], []));
  expect(trail.map(c => [c.number, c.title, c.stops.map(x => x.title)])).toEqual([
    ['2', 'Limits', ['A preview', 'The limit']], ['3', 'Derivatives', ['Defining it', 'As a function']], ['', 'Index', ['Index']]]);
  expect(trail[0].stops[1].pages).toBe(7);
  expect(buildTrail(courseMap([{ ...book, sections: [s('a', 'One', 1), s('b', 'Two', 1)] }], [])).map(c => c.title)).toEqual(['Calculus']);
  expect([splitTitle('3D graphics'), splitTitle('2024 report')]).toEqual([['', '3D graphics'], ['', '2024 report']]);
});
it('shows a video of several sections once, covers a chapter video, and keeps videos whose sections are gone', () => {
  const trail = buildTrail(courseMap([book], [video('joined', '2.1+2.2'), video('chapter', '3'), video('lost', 'old-id')]));
  expect(trail[0].stops.map(x => [x.video?.id, x.same])).toEqual([['joined', false], ['joined', true]]);
  expect(trail[1].stops.map(x => [x.video?.id, x.same])).toEqual([['chapter', false], ['chapter', true]]);
  expect(trail[trail.length - 1]).toMatchObject({ extra: true, stops: [{ title: 'lost' }] });
  expect(countStops(trail[0].stops)).toEqual({ made: 2, watched: 0, all: 2 });
});
it('stands at the video to go on with, then at the next section to make', () => {
  const at = (videos: VideoBundle[]) => currentStop(buildTrail(courseMap([book], videos)))?.id;
  expect(at([])).toBe('2.1');
  expect(at([video('v1', '2.1'), video('v2', '2.2')])).toBe('2.1');
  saveWatchProgress('v1', 100, 100, true);
  expect(at([video('v1', '2.1'), video('v2', '2.2')])).toBe('2.2');
  saveWatchProgress('v2', 100, 100, true);
  expect(at([video('v1', '2.1'), video('v2', '2.2')])).toBe('3.1');
});
it('opens chapters in use, but only the current one in a long book', () => {
  const chapters = Array.from({ length: 12 }, (_, c) => [s(`${c + 1}`, `${c + 1} Chapter`, 1), ...Array.from({ length: 5 }, (_, i) => s(`${c + 1}.${i + 1}`, `Section ${i}`, 2))]).flat();
  const videos = [video('a', '1.1'), video('b', '4.1')];
  saveWatchProgress('a', 100, 100, true);
  const open = (sections: typeof chapters) => { const t = buildTrail(courseMap([{ ...book, sections }], videos)); return t.filter(c => openAtFirst(t, currentStop(t)).has(c.key)).map(c => c.number); };
  expect(open(chapters)).toEqual(['4']);
  expect(open(chapters.slice(0, 24))).toEqual(['1', '4']);
});
it('sends picks per source in reading order and a whole chapter as the chapter', () => {
  const trail = buildTrail(courseMap([book], []));
  expect(picksOf(trail, new Set(['b/3.1', 'b/2.2']))).toEqual([{ sourceId: 'b', sectionIds: ['2.2', '3.1'] }]);
  expect(picksOf(trail, new Set(['b/3.2', 'b/3.1']))).toEqual([{ sourceId: 'b', sectionIds: ['3'] }]);
});

it('shows a deck once when it is there as PowerPoint and as PDF, and joins photos of the same notes', () => {
  const file = (name: string, title: string) => ({ id: name, name, pdfPath: `/${name}`, sections: [s('x', title, 1)] });
  const all = [file('Union-Find.pdf', 'Quick-Find'), file('Union-Find.pptx', 'Quick-Find'), file('Nov 2nd page 1.jpeg', 'Heaps'), file('Nov 2nd page 2.jpeg', 'Nov 2nd page 2.jpeg'), file('Nov 4th page 1.jpeg', 'Trees')];
  const trail = buildTrail(courseMap(all, []));
  expect(trail.map(c => [c.title, c.stops.map(x => x.title)])).toEqual([['Union-Find', ['Quick-Find']], ['Nov 2nd', ['Heaps', 'Nov 2nd page 2']], ['Nov 4th', ['Trees']]]);
  expect(picksOf(trail, new Set(trail[1].stops.map(x => x.key)))).toEqual([{ sourceId: 'Nov 2nd page 1.jpeg', sectionIds: ['x'] }, { sourceId: 'Nov 2nd page 2.jpeg', sectionIds: ['x'] }]);
});
it('finds the video of a heading that was folded into another section', () => {
  const tidy = { ...book, sections: [{ ...s('t', 'Directed Graph', 1), merged: ['slide-5', 'slide-6'] }] };
  expect(buildTrail(courseMap([tidy], [video('old', 'slide-6')]))[0].stops[0].video?.id).toBe('old');
});
