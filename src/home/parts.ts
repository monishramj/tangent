// Where each section starts in a video that covers several: read from the paragraphs its scenes were made from.
import { DEFAULT_GAP_SEC } from '@motion/player/queue';
import type { StoredScene } from '../storage/videos';

/** One start per set of paragraph ids, in book order; undefined where the video doesn't say (older videos, scenes not made yet). */
export function partStarts(scenes: Pick<StoredScene, 'timeline' | 'passageIds'>[], parts: ReadonlySet<string>[]): (number | undefined)[] {
  let from = 0;
  const starts = scenes.reduce<number[]>((at, s) => [...at, at[at.length - 1] + s.timeline.totalSec + DEFAULT_GAP_SEC], [0]);
  return parts.map((ids, part) => {
    // The opening may already mention a later section, so only the first part can start there.
    for (let i = Math.max(from, part ? 1 : 0); i < scenes.length; i++) {
      const cited = (scenes[i].passageIds ?? []).flat(), own = cited.filter(id => ids.has(id)).length;
      if (own && own * 2 >= cited.length) { from = i + 1; return starts[i]; }
    }
  });
}
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
