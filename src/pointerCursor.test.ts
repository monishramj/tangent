import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('assigns the shared pointer cursor only to enabled controls and clickable rows', () => {
  const css = readFileSync('src/index.css', 'utf8');
  const rule = css.match(/:where\(\s*button,[\s\S]+?cursor: pointer;\s*}/)?.[0];
  expect(rule).toBeTruthy();
  const style = document.createElement('style');
  style.textContent = rule!;
  const fixture = document.createElement('div');
  fixture.innerHTML = `<button>Play</button><button disabled>Save</button><a href="#course">Course</a>
    <div role="menuitem" aria-disabled="true">Locked</div><div role="tab">Chat</div>
    <summary>More</summary><select><option>Auto</option></select><label><input type="checkbox">Captions</label>
    <label><input type="radio" disabled>Unavailable</label><div data-clickable>Section</div>`;
  document.head.append(style);
  document.body.append(fixture);
  try {
    expect(Array.from(fixture.children, el => getComputedStyle(el).cursor === 'pointer')).toEqual([
      true, false, true, false, true, true, true, true, false, true,
    ]);
  } finally { fixture.remove(); style.remove(); }
});
