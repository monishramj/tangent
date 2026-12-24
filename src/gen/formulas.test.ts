import { expect, it } from 'vitest';
import { formulaPrompt, parseFormulas } from './formulas';

it('lists each formula with its place and flat text, and keeps only readable answers', () => {
  const wanted = { 7: { page: 3, bbox: [.4, .25, .6, .3], orig: '𝜎 √ 𝑛' }, 8: { page: 3, bbox: [], orig: 'x' }, 9: { page: 3, bbox: [], orig: 'y' } };
  expect(formulaPrompt(wanted)).toContain('7 (25% down, 40% across): "𝜎 √ 𝑛"');
  expect(parseFormulas('```json\n{"7": "$$\\\\frac{\\\\sigma}{\\\\sqrt{n}}$$", "8": 4, "99": "z"}\n```', wanted)).toEqual({ 7: '\\frac{\\sigma}{\\sqrt{n}}', 8: '', 9: '' });
  expect(() => parseFormulas('[]', wanted)).toThrow();
});
