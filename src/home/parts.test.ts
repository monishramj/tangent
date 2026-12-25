import { expect, it } from 'vitest';
import type { StoredScene } from '../storage/videos';
import { clock, partStarts } from './parts';

const scene = (passageIds: string[][] | undefined, totalSec = 10) => ({ timeline: { totalSec, events: [] }, passageIds }) as unknown as StoredScene;
const a = new Set(['p1', 'p2']), b = new Set(['p3', 'p4']), c = new Set(['p5']);

it('finds the scene where each section takes over, counting the pause between scenes', () => {
  const scenes = [scene([['p5'], ['p1']]), scene([['p2'], ['p2', 'p3']]), scene([['p3'], ['p4']]), scene([['p1'], ['p5']])];
  expect(partStarts(scenes, [a, b, c])).toEqual([0, 21.2, 31.8].map(n => expect.closeTo(n, 5)));
});
it('says nothing about a section no scene is about, and still finds the next one', () => {
  expect(partStarts([scene([['p1']]), scene([['p5']])], [a, b, c])).toEqual([0, undefined, 10.6]);
  expect(partStarts([scene(undefined), scene(undefined)], [a, b])).toEqual([undefined, undefined]);
  expect(partStarts([], [a])).toEqual([undefined]);
});
it('writes a time like the player does', () => expect([clock(0), clock(125.9)]).toEqual(['0:00', '2:05']));
