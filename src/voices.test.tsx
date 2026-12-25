import { existsSync, readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { addManyVoices, extra } from '@/dev/manyVoices';
import Voices from '@/home/settings/Voices';
import Setup, { type Info } from '@/setup/Setup';
import lines from '@/setup/lines.json';
import { VOICES, reader, speakersOf, voiceNames } from './voices';

const api = vi.hoisted(() => ({ traced: vi.fn() }));
vi.mock('@/devlog', async load => ({ ...await load<object>(), traced: api.traced }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }));
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('a voice added here has its recordings and the same speakers in the sidecar', () => {
  const python = JSON.parse(/^SPEAKERS = (.*)$/m.exec(readFileSync('sidecar/tangent_sidecar/voices.py', 'utf8'))![1].replace(/None/g, 'null'));
  expect(Object.fromEntries(Object.entries(python).map(([k, v]) => [k, Object.keys(v as object)]))).toEqual(Object.fromEntries(voiceNames.map(v => [v, speakersOf(v).map(([id]) => id)])));
  for (const id of voiceNames.flatMap(v => speakersOf(v).map(([who]) => reader(v, who)))) {
    expect(lines).toHaveProperty(id);
    for (const line of Object.keys(lines.caramel)) expect(existsSync(`src/assets/voices/${id}-${line}.mp3`), `${id}-${line}`).toBe(true);
  }
});

it('setup and Settings hold as many voices as there are, each with its own speakers', async () => {
  addManyVoices();
  const byName = <T,>(of: (v: { name: string; size: number; fits: boolean }) => T) => Object.fromEntries(extra.map(v => [v.name, of(v)]));
  const info = { best: 'caramel', fits: { caramel: true, neutts: true, ...byName(v => v.fits) }, sizes: { caramel: 3e9, neutts: 8e7, ...byName(v => v.size) }, tools: 1e9, tuck: true } as unknown as Info;
  vi.useFakeTimers();
  render(<Setup info={info} />);
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  press('Start'); await act(() => vi.advanceTimersByTimeAsync(1000)); press('Skip');
  fireEvent.click(screen.getByRole('button', { name: /^Voice: Caramel/ }));
  const list = screen.getByRole('radiogroup', { name: 'Voices' });
  expect(list.children).toHaveLength(voiceNames.length);
  expect(list.lastElementChild!.textContent).toMatch(/^Comet.*Too big/); // what this computer can't run comes last
  fireEvent.click(within(list).getByRole('radio', { name: /^Basalt/ }));
  expect(within(screen.getByRole('radiogroup', { name: 'Basalt speaker' })).getAllByRole('radio')).toHaveLength(18);
  fireEvent.click(screen.getByRole('radio', { name: 'Rosa' }));
  expect(screen.getByRole('button', { name: 'Voice: Basalt, Rosa' })).toBeTruthy();
  cleanup(); vi.useRealTimers();

  (window as unknown as { __TAURI_INTERNALS__: object }).__TAURI_INTERNALS__ = {};
  api.traced.mockResolvedValue({ using: 'v5', best: 'caramel', old: 0, voices: voiceNames.map((name, i) => ({ name, fits: name as string !== 'v4', ready: i > 6, size: 1e8, disk: i > 6 ? 1e8 : 0 })) });
  render(<Voices />);
  expect(await screen.findAllByRole('button', { name: /settings$/ })).toHaveLength(voiceNames.length);
  const rows = screen.getAllByRole('button', { name: /settings$/ }).map(b => b.getAttribute('aria-label'));
  expect([rows[0], rows[rows.length - 1]]).toEqual([`${VOICES['v5' as 'caramel'].title} settings`, 'Comet settings']);
  delete (window as unknown as { __TAURI_INTERNALS__?: object }).__TAURI_INTERNALS__;
});
