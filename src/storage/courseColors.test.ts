import { expect, it } from 'vitest';
import { colorCourses, colorStyle, courseColors, nextColor } from './courseColors';

it('gives every course its own colour before one repeats, and leaves chosen ones and folders alone', () => {
  const courses = [{ id: 'a' }, { id: 'b', color: courseColors[0] }, { id: 'f', parentId: 'a' }, { id: 'c', color: 'plaid' }, ...Array.from({ length: 6 }, (_, i) => ({ id: `${i}` }))];
  const colored = colorCourses(courses as { id: string; parentId?: string; color?: string }[]);
  expect(colored[1].color).toBe(courseColors[0]);
  expect(colored[2].color).toBeUndefined();
  const used = colored.filter(c => !c.parentId).map(c => c.color);
  expect(new Set(used.slice(0, 8)).size).toBe(8);
  expect(colorCourses(colored)).toEqual(colored);
  expect(nextColor(used)).not.toBe(used[8]);
  expect(colorStyle('plaid')).toBeUndefined();
});
