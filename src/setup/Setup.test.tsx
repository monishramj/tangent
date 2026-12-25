import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { checksPassed } from '@/firstLaunch/checks';
import { getChoice } from '@/llm/registry';
import Setup, { type Info, type Progress } from './Setup';
import { reader, speakersOf, voiceNames } from '@/voices';
import { sameWord, spoken, type Reader } from './sound';

const calls: [string, unknown][] = [];
let room = 0;
let status: Partial<Progress>, ai: Record<string, unknown>;
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (name: string, args?: { provider?: string }) => {
  calls.push([name, args]);
  if (name === 'bootstrap_status') return { phase: 'packages', message: '', done: 1e9, total: 5e9, ...status };
  if (name === 'bootstrap_stretch') return room;
  if (name === 'launch_checks') return ai[args!.provider!];
} }));
const info: Info = { best: 'caramel', fits: { caramel: true, neutts: true }, sizes: { caramel: 3.6e9, neutts: 8e7 }, tools: 1.5e9, tuck: true };
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const ok = { installed: 'ok', signedIn: 'ok' }, missing = { installed: 'missing', signedIn: 'skipped' };

beforeEach(() => {
  vi.useFakeTimers(); localStorage.clear(); calls.length = 0; status = { status: 'installing' }; ai = { claude: missing, codex: ok };
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('fetch', async () => { throw new Error('no sound here'); });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

test('a first run picks a voice and the AI that is there, downloads, and opens the app', async () => {
  render(<Setup info={info} />);
  press('Start'); press('Skip');
  press(/^Voice: Caramel, Woman/); fireEvent.click(screen.getByRole('radio', { name: /NeuTTS Mini/ })); fireEvent.click(screen.getByRole('radio', { name: 'Oscar' }));
  press('Use this voice'); await pass(10);
  expect(screen.getByRole('radio', { name: /Codex/ }).getAttribute('aria-checked')).toBe('true');
  press('Continue'); await pass(10);
  expect([getChoice(), checksPassed()]).toEqual(['codex', true]);
  expect(calls).toContainEqual(['bootstrap_start', { voice: 'neutts', speaker: 'oscar' }]);
  screen.getByText('1.0 of 5.0 GB');
  press('Tuck it away'); await pass(300);
  expect(calls).toContainEqual(['bootstrap_tuck', { on: true }]);
  status = { status: 'complete' }; await pass(500); await pass(300);
  expect(calls).toContainEqual(['bootstrap_tuck', { on: false }]);
  expect(calls.some(c => c[0] === 'bootstrap_open')).toBe(false);
  press('Open Tangent');
  expect(calls[calls.length - 1][0]).toBe('bootstrap_open');
});

test('the voices open down in a window that grows for them, and up where the screen is too low', async () => {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(190);
  render(<Setup info={info} />); press('Start'); press('Skip');
  const open = async (height: number) => { room = height; press(/^Voice:/); await pass(1); return screen.getByRole('radiogroup', { name: 'Voices' }); };
  const list = await open(900);
  expect(list.getAttribute('data-way')).toBe('down');
  expect(calls).toContainEqual(['bootstrap_stretch', { height: 246 }]);
  press(/^Voice:/); await pass(1);
  expect(calls[calls.length - 1]).toEqual(['bootstrap_stretch', { height: 0 }]);
  expect((await open(200)).getAttribute('data-way')).toBe('up');
  expect(screen.getByRole('dialog', { name: 'Voices' }).className).toContain('ui-menu-above');
  vi.restoreAllMocks();
});

test('a computer too small for Caramel can hear it and not take it, and the AI can wait', async () => {
  ai = { claude: missing, codex: { installed: 'ok', signedIn: 'signed_out' } };
  render(<Setup info={{ ...info, best: 'neutts', fits: { caramel: false, neutts: true } }} />);
  press('Start'); press('Skip');
  press(/^Voice: NeuTTS/); fireEvent.click(screen.getByRole('radio', { name: /^Caramel/ }));
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Use this voice' }).disabled).toBe(true);
  fireEvent.click(screen.getByRole('radio', { name: /^NeuTTS/ })); press('Use this voice'); await pass(10);
  screen.getByText(/Claude Code isn’t installed/);
  fireEvent.click(screen.getByRole('radio', { name: /Codex/ })); screen.getByText(/Not signed in/);
  ai.codex = ok; fireEvent.focus(window); await pass(10); // back from the terminal
  screen.getByText('Connected.');
  fireEvent.click(screen.getByRole('radio', { name: /Claude/ })); press('Do this later'); await pass(10);
  expect(checksPassed()).toBe(false);
});

test('after an update only the download shows, a failure can be tried again, and the app opens by itself', async () => {
  localStorage.setItem('tangent.provider', 'claude'); (await import('@/firstLaunch/checks')).markChecksPassed();
  status = { status: 'failed', message: 'The download didn’t finish.' };
  render(<Setup info={info} />); await pass(10);
  screen.getByText('Tangent was updated'); expect(screen.getByRole('alert').textContent).toBe('The download didn’t finish.');
  status = { status: 'complete' }; press('Try again'); await pass(10);
  expect(calls.filter(c => c[0] === 'bootstrap_start')).toEqual([['bootstrap_start', { voice: null, speaker: null }], ['bootstrap_start', { voice: null, speaker: null }]]);
  expect(calls[calls.length - 1][0]).toBe('bootstrap_open');
});

test('the sound button turns the sound off and on, and Return goes on', () => {
  render(<Setup info={info} />);
  press('Turn sound off'); press('Turn sound on'); screen.getByRole('button', { name: 'Turn sound off' });
  fireEvent.keyDown(document.body, { key: 'Enter' });
  screen.getByRole('button', { name: 'Skip' });
});

test('every word that moves a drawing is said by every speaker, and a swap goes on at the same word', () => {
  for (const voice of voiceNames.flatMap(v => speakersOf(v).map(([id]) => reader(v, id) as Reader))) for (const [line, words] of [['hello', 'this it into'], ['how', 'pick draw if lost'], ['lesson', 'throw it and up stops falls hand']] as const)
    for (const word of words.split(' ')) expect(spoken(voice, line, word).end, `${voice} ${line} ${word}`).toBeGreaterThan(0);
  const stops = spoken('caramel', 'lesson', 'stops');
  expect(sameWord('caramel', 'neutts', 'lesson', stops.start)).toBe(spoken('neutts', 'lesson', 'stops').start);
});
