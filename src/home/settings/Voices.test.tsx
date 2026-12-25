import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import Voices from './Voices';

const api = vi.hoisted(() => ({ traced: vi.fn(), tell: undefined as undefined | ((e: { payload: { done: number } }) => void) }));
vi.mock('@/devlog', () => ({ traced: api.traced, devlog: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async (_: string, tell: typeof api.tell) => { api.tell = tell; return () => {}; }) }));

const status = (using: string, small = 0, old = 0) => ({ using, best: 'caramel', old, voices: [
  { name: 'caramel', fits: true, ready: true, size: 3.65e9, disk: 3.65e9 }, { name: 'neutts', fits: true, ready: small > 0, size: 8e7, disk: small }] });
const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => { api.traced.mockReset(); Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} }); });
afterEach(() => { cleanup(); delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__; });

it('switches voice, then offers to delete the other one and asks first', async () => {
  api.traced.mockResolvedValueOnce(status('caramel', 9e7)).mockResolvedValueOnce(status('neutts', 9e7)).mockResolvedValueOnce(status('neutts', 9e7));
  render(<Voices />);
  expect(await screen.findByText('In use')).toBeTruthy();
  fireEvent.click(button('Caramel settings'));
  expect(screen.queryByRole('button', { name: 'Delete Caramel' })).toBeNull(); // the one that speaks stays
  fireEvent.click(button('Caramel settings'));
  await act(async () => fireEvent.click(button('Use NeuTTS Mini')));
  expect(api.traced).toHaveBeenLastCalledWith('sidecar_call', 'voice_use', { method: 'voice_use', params: { name: 'neutts' } }, undefined);
  fireEvent.click(button('Caramel settings')); fireEvent.click(button('Delete Caramel'));
  expect(api.traced).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Delete Caramel and free 3.6 GB? You can download it again.')).toBeTruthy();
  await act(async () => fireEvent.click(button('Delete')));
  expect(api.traced).toHaveBeenLastCalledWith('sidecar_call', 'voice_delete', { method: 'voice_delete', params: { name: 'caramel' } }, undefined);
});

it('keeps a download going when Settings is closed, and can stop it', async () => {
  let signal!: AbortSignal;
  api.traced.mockImplementation((_, method, __, s) => method === 'voice_status' ? Promise.resolve(status('caramel'))
    : new Promise((_, reject) => { signal = s; s.addEventListener('abort', () => reject(new Error('stopped'))); }));
  const first = render(<Voices />);
  const get = await screen.findByRole('button', { name: 'Download NeuTTS Mini' });
  await act(async () => fireEvent.click(get));
  first.unmount();
  expect(signal.aborted).toBe(false);
  render(<Voices />);
  await act(async () => api.tell!({ payload: { done: 4e7 } }));
  expect((await screen.findByRole('progressbar', { name: 'Downloading NeuTTS Mini' }) as HTMLProgressElement).value).toBe(4e7);
  await act(async () => fireEvent.click(button('Stop')));
  expect(signal.aborted).toBe(true);
  expect(await screen.findByRole('button', { name: 'Download NeuTTS Mini' })).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull(); // stopping is not an error
});

it('offers to delete what an older version left behind', async () => {
  api.traced.mockResolvedValue(status('caramel', 0, 2.25e8));
  render(<Voices />);
  fireEvent.click(await screen.findByRole('button', { name: 'Delete old voice' }));
  expect(screen.getByText('Delete the old voice and free 225 MB?')).toBeTruthy();
});

it('a voice has its own speaker, heard as soon as it is picked', async () => {
  const man = status('caramel'); (man.voices[0] as { speaker?: string }).speaker = 'man';
  const heard = vi.fn(async (_: string) => { throw new Error('no sound here'); }); vi.stubGlobal('fetch', heard);
  api.traced.mockResolvedValueOnce(status('caramel')).mockResolvedValueOnce(man);
  render(<Voices />);
  fireEvent.click(await screen.findByRole('button', { name: 'Caramel settings' }));
  await act(async () => fireEvent.click(screen.getByRole('radio', { name: 'Man' })));
  expect(heard.mock.calls[0][0]).toContain('caramel-man-lesson');
  expect(api.traced).toHaveBeenLastCalledWith('sidecar_call', 'voice_speaker', { method: 'voice_speaker', params: { name: 'caramel', speaker: 'man' } }, undefined);
  expect(screen.getByRole('radio', { name: 'Man' }).getAttribute('aria-checked')).toBe('true');
  vi.unstubAllGlobals();
});
