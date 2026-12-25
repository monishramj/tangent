import { afterEach, expect, it, vi } from 'vitest';
import { GLASS_KEY, applyGlass, captionSize, dropGlassIfSlow, stepPreference, uiZoom } from './displayPreferences';

afterEach(() => { localStorage.clear(); vi.unstubAllGlobals(); });

it('steps from the saved app zoom, clamps at both limits and resets', () => {
  localStorage.setItem(uiZoom.key, '90');
  for (let i = 0; i < 2; i++) stepPreference(uiZoom, -1);
  expect(localStorage.getItem(uiZoom.key)).toBe('80');
  for (let i = 0; i < 8; i++) stepPreference(uiZoom, 1);
  expect(localStorage.getItem(uiZoom.key)).toBe('150');
  stepPreference(uiZoom, 0);
  expect(localStorage.getItem(uiZoom.key)).toBe('100');
});

it('recovers from an invalid size and clamps saved captions', () => {
  localStorage.setItem(captionSize.key, '999');
  stepPreference(captionSize, 1);
  expect(localStorage.getItem(captionSize.key)).toBe('20');
  for (let i = 0; i < 20; i++) stepPreference(captionSize, -1);
  expect(localStorage.getItem(captionSize.key)).toBe('12');
});

it('keeps frosted glass on until it is turned off', () => {
  const now = () => { applyGlass(); return document.documentElement.dataset.glass; };
  expect(now()).toBe('on');
  localStorage.setItem(GLASS_KEY, 'off'); expect(now()).toBe('off');
});

it('turns frosted glass off on a computer too slow for it, unless it was chosen', () => {
  const run = (gap: (i: number) => number) => {
    const queue: FrameRequestCallback[] = []; let now = 1000;
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => queue.push(f));
    dropGlassIfSlow();
    for (let i = 0; queue.length; i++) queue.shift()!(now += gap(i));
    return localStorage.getItem(GLASS_KEY);
  };
  expect(run(() => 16)).toBeNull();
  expect(run(i => i === 3 ? 900 : 33)).toBeNull(); // one stall
  localStorage.setItem(GLASS_KEY, 'on'); expect(run(() => 200)).toBe('on');
  localStorage.clear(); expect(run(() => 200)).toBe('off');
  expect(document.documentElement.dataset.glass).toBe('off');
});
