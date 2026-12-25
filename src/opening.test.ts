import { expect, test, vi } from 'vitest';
import { lift } from './opening';

test('the drawn logo leaves once it is finished, and at once when nothing moves', async () => {
  vi.useFakeTimers();
  document.body.innerHTML = '<div id="opening"></div>';
  let done = () => {}; const page = document.getElementById('opening')!;
  page.getAnimations = () => [{ finished: new Promise<void>(r => { done = r; }) } as unknown as Animation];
  const lifted = lift(); await Promise.resolve();
  expect(page.style.opacity).toBe('');
  done(); await lifted;
  expect(page.style.opacity).toBe('0');
  vi.advanceTimersByTime(500);
  expect(document.getElementById('opening')).toBeNull();
  await lift();
  vi.useRealTimers();
});
