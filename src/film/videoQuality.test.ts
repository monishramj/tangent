import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { autoVideoWidth, setVideoQuality, useVideoQuality, videoQualityAttempts, videoQualities } from './videoQuality';

afterEach(() => localStorage.clear());

it('keeps Auto at the device-width cap and offers descending backing widths for fixed quality', () => {
  expect(autoVideoWidth(1100, 2)).toBe(1424);
  expect(autoVideoWidth(480, 1.25)).toBe(600);
  expect(videoQualities.map(q => videoQualityAttempts(q, 600)[0].width)).toEqual([600, 1280, 1920, 2560, 3840]);
  expect(videoQualityAttempts('4K', 1424).map(x => x.width)).toEqual([3840, 2560, 1920, 1280, 960]);
});

it('keeps the saved selection across a remount and ignores invalid settings', () => {
  localStorage.setItem('tangent.videoQuality', 'invalid');
  const initial = renderHook(useVideoQuality);
  expect(initial.result.current).toBe('Auto');
  act(() => setVideoQuality('1440p'));
  expect(initial.result.current).toBe('1440p');
  initial.unmount();
  expect(renderHook(useVideoQuality).result.current).toBe('1440p');
});
