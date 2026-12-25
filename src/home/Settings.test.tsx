import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import Settings from './Settings';
import { onAskReport } from '@/report';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(null) }));

const api = vi.hoisted(() => ({ getVersion: vi.fn(), checkForUpdate: vi.fn(), installUpdate: vi.fn() }));
vi.mock('@tauri-apps/api/app', () => ({ getVersion: api.getVersion }));
vi.mock('@/update', () => ({ checkForUpdate: api.checkForUpdate, installUpdate: api.installUpdate }));

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  api.getVersion.mockResolvedValue('0.1.1');
  api.checkForUpdate.mockResolvedValue(null);
  api.installUpdate.mockResolvedValue(false);
});
afterEach(() => { cleanup(); delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__; });
function openInstalled() {
  Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
  render(<Settings onBack={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Updates & About' }));
  return screen.getByRole('region', { name: 'Updates & About' });
}

it('asks for a problem report', () => {
  const asked = vi.fn(), stop = onAskReport(asked);
  render(<Settings onBack={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Updates & About' }));
  fireEvent.click(screen.getByRole('button', { name: 'Report a problem' }));
  expect(asked).toHaveBeenCalledOnce();
  stop();
});
it('explains browser availability without calling native APIs', () => {
  render(<Settings onBack={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Updates & About' }));
  expect(screen.getByText('Updates are available in the installed app')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Check for updates' })).toBeNull();
  expect(api.getVersion).not.toHaveBeenCalled();
  expect(api.checkForUpdate).not.toHaveBeenCalled();
  expect(api.installUpdate).not.toHaveBeenCalled();
});
it('reads the installed version and shows checking then up-to-date state', async () => {
  let finish!: (result: null) => void;
  api.checkForUpdate.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const updates = openInstalled();
  expect(await within(updates).findByText('Version 0.1.1')).toBeTruthy();
  const button = screen.getByRole('button', { name: 'Check for updates' });
  fireEvent.click(button);
  expect(within(updates).getByRole('status').textContent).toBe('Checking for updates…');
  expect((button as HTMLButtonElement).disabled).toBe(true);
  await act(async () => finish(null));
  expect(within(updates).getByRole('status').textContent).toBe('Tangent is up to date.');
  expect((button as HTMLButtonElement).disabled).toBe(false);
});
it('offers installation only after a check and restores it when confirmation is declined', async () => {
  api.checkForUpdate.mockResolvedValue({ version: '0.2.0' });
  openInstalled();
  expect(screen.queryByRole('button', { name: 'Install and restart' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
  expect(await screen.findByText('Tangent 0.2.0 is available.')).toBeTruthy();
  expect(api.installUpdate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Install and restart' }));
  await waitFor(() => expect((screen.getByRole('button', { name: 'Install and restart' }) as HTMLButtonElement).disabled).toBe(false));
  expect(api.installUpdate).toHaveBeenCalledOnce();
  expect(screen.getByText('Tangent 0.2.0 is available.')).toBeTruthy();
});
it('shows installation progress and keeps actions disabled while restarting', async () => {
  api.checkForUpdate.mockResolvedValue({ version: '0.2.0' });
  let finish!: (result: boolean) => void;
  api.installUpdate.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  openInstalled();
  fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Install and restart' }));
  expect(screen.getByText('Installing update…')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Check for updates' }) as HTMLButtonElement).disabled).toBe(true);
  await act(async () => finish(true));
  expect(screen.getByText('Restarting…')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Install and restart' }) as HTMLButtonElement).disabled).toBe(true);
});
it('reports check and installation failures and lets the user retry', async () => {
  api.checkForUpdate.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ version: '0.2.0' });
  api.installUpdate.mockRejectedValueOnce(new Error('download failed'));
  openInstalled();
  fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
  expect((await screen.findByRole('alert')).textContent).toContain('reach the network');
  fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Install and restart' }));
  expect((await screen.findByRole('alert')).textContent).toContain('install the update');
  expect((screen.getByRole('button', { name: 'Install and restart' }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Install and restart' }));
  await waitFor(() => expect(api.installUpdate).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole('alert')).toBeNull();
});
it('reports version lookup failures while retaining the update check', async () => {
  api.getVersion.mockRejectedValue(new Error('version unavailable'));
  openInstalled();
  expect((await screen.findByRole('alert')).textContent).toContain('read the app version');
  expect((screen.getByRole('button', { name: 'Check for updates' }) as HTMLButtonElement).disabled).toBe(false);
});

it('shows the Claude checks on Setup and keeps Continue off until they pass', async () => {
  vi.mocked(invoke).mockResolvedValue({ installed: 'missing', version: null, signedIn: 'skipped' });
  render(<Settings onBack={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Setup' }));
  expect(await screen.findByRole('heading', { name: 'Before you start' })).toBeTruthy();
  expect(screen.getByText("Claude Code isn't installed.")).toBeTruthy();
  expect(screen.queryByText(/ollama/i)).toBeNull();
  expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(true);
  expect(invoke).toHaveBeenCalledWith('launch_checks', { provider: 'claude' });
});

it('navigates sections without losing playback changes and mounts the shortcuts section', () => {
  render(<Settings onBack={() => {}} />);
  const nav = screen.getByRole('navigation', { name: 'Settings sections' });
  expect(within(nav).getByRole('button', { name: 'General' }).getAttribute('aria-current')).toBe('page');
  fireEvent.click(within(nav).getByRole('button', { name: 'Playback' }));
  fireEvent.change(screen.getByLabelText(/^Speed/), { target: { value: '1.5' } });
  fireEvent.click(within(nav).getByRole('button', { name: 'Keyboard shortcuts' }));
  expect(screen.getByRole('region', { name: 'Keyboard shortcuts' }).querySelector('button')).toBeTruthy(); // real ShortcutsSection (keybinds) is mounted
  fireEvent.click(within(nav).getByRole('button', { name: 'Playback' }));
  expect((screen.getByLabelText(/^Speed/) as HTMLSelectElement).value).toBe('1.5');
});
it('records the time of a successful manual check', async () => {
  openInstalled();
  expect(screen.getByText('Not checked yet this visit.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
  await screen.findByText('Tangent is up to date.');
  expect(screen.getByText(/Last checked/).querySelector('time')?.dateTime).toBeTruthy();
});

it('shows installed providers and uses the saved choice for Setup', async () => {
  Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} });
  vi.mocked(invoke).mockResolvedValue({
    installed: 'ok', version: '0.167.2', signedIn: 'ok', installations: ['codex', 'agy'],
  });
  render(<Settings onBack={() => {}} />);
  expect(await screen.findByRole('option', { name: 'Claude Code, not installed' })).toBeTruthy();
  expect(screen.getByRole('option', { name: 'Codex, installed' })).toBeTruthy();
  expect((screen.getByRole('option', { name: 'Antigravity, installed, experimental' }) as HTMLOptionElement).disabled).toBe(false);
  fireEvent.change(screen.getByLabelText('AI provider'), { target: { value: 'codex' } });
  expect(localStorage.getItem('tangent.provider')).toBe('codex');
  fireEvent.click(screen.getByRole('button', { name: 'Setup' }));
  expect(await screen.findByText("You're logged in to Codex.")).toBeTruthy();
  expect(invoke).toHaveBeenCalledWith('launch_checks', { provider: 'codex' });
});

it('remembers whole-video and per-step models for each provider', () => {
  render(<Settings onBack={() => {}} />);
  const provider = screen.getByLabelText('AI provider');
  const model = screen.getByLabelText<HTMLSelectElement>('Model');
  const summary = screen.getByText('Advanced');
  const advanced = summary.closest('details')!;

  expect(model.value).toBe('haiku');
  expect(advanced.open).toBe(false);
  fireEvent.click(summary);
  expect(advanced.open).toBe(true);
  for (const step of ['Script', 'Drawings', 'Animation', 'Visual check', 'Repairs']) {
    const picker = screen.getByLabelText<HTMLSelectElement>(step);
    expect(picker.options[0].text).toBe('Same as video');
  }

  const script = screen.getByLabelText<HTMLSelectElement>('Script');
  fireEvent.change(model, { target: { value: 'opus' } });
  fireEvent.change(script, { target: { value: 'sonnet' } });
  fireEvent.change(provider, { target: { value: 'agy' } });
  expect(model.value).toBe('gemini-3.8-flash-medium');
  expect(model.options).toHaveLength(2);
  expect(script.options).toHaveLength(3);
  expect(script.value).toBe('');
  fireEvent.change(model, { target: { value: 'gemini-3.8-flash-high' } });
  fireEvent.change(provider, { target: { value: 'claude' } });
  expect(model.value).toBe('opus');
  expect(script.value).toBe('sonnet');
  fireEvent.change(script, { target: { value: '' } });
  fireEvent.change(provider, { target: { value: 'agy' } });
  expect(model.value).toBe('gemini-3.8-flash-high');
  fireEvent.change(provider, { target: { value: 'claude' } });
  expect(script.value).toBe('');
});
