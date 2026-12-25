import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from './App';
import { memoryJsonStore } from './storage/store';
import { fakeVideoStore } from './storage/videos';
import { isMac } from './keybinds';

const setZoom = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('@tauri-apps/api/webview', () => ({ getCurrentWebview: () => ({ setZoom }) }));
vi.mock('./home/Home', () => ({ default: () => null }));
vi.mock('./player/PlayerScreen', () => ({ default: () => null }));
vi.mock('./menu', () => ({ startMenuBridge: () => {}, syncMenu: () => {} }));
vi.mock('./devmode/DevPanel', () => ({ default: () => null }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

it('restores native webview zoom and updates it through the app shortcuts', async () => {
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  localStorage.setItem('tangent.checksPassed', '1');
  localStorage.setItem('tangent.uiZoom', '80');
  render(<App store={memoryJsonStore()} videoStore={fakeVideoStore()} />);
  await waitFor(() => expect(setZoom).toHaveBeenLastCalledWith(0.8));
  const mod = isMac() ? { metaKey: true } : { ctrlKey: true };
  fireEvent.keyDown(window, { key: '=', ...mod });
  expect(setZoom).toHaveBeenLastCalledWith(0.9);
  fireEvent.keyDown(window, { key: '0', ...mod });
  expect(setZoom).toHaveBeenLastCalledWith(1);
  expect(localStorage.getItem('tangent.uiZoom')).toBe('100');
});
