// The setup with a pretend computer: /src/dev/setup.html?claude=missing|signed_out|failed&codex=…&small&fail&updated&many&secs=20
import type { Progress } from '@/setup/Setup';
import { addManyVoices, extra } from './manyVoices';

const q = new URLSearchParams(location.search), secs = Number(q.get('secs') ?? 20), tools = 1.5e9, sizes: Record<string, number> = { caramel: 3652218544, neutts: 79509807 };
try { localStorage.removeItem('tangent.checksPassed'); } catch { /* private window */ }
if (q.has('many')) { addManyVoices(); for (const v of extra) sizes[v.name] = v.size; }
let began = 0, total = tools + sizes.caramel, failed = q.has('fail');
const answers: Record<string, (args: Record<string, string>) => unknown> = {
  bootstrap_info: () => ({ best: q.has('small') ? 'neutts' : 'caramel', fits: { caramel: !q.has('small'), neutts: true, ...Object.fromEntries(extra.map(v => [v.name, v.fits])) }, sizes, tools, tuck: true }),
  bootstrap_start: ({ voice }) => { began = performance.now(); total = tools + sizes[voice ?? 'caramel']; },
  bootstrap_status: (): Progress => {
    const part = Math.min(1, (performance.now() - began) / 1000 / secs), done = total * part, phase = done < tools ? 'packages' : 'voice';
    if (failed && part > .4) { failed = false; return { status: 'failed', phase, message: 'Download or install failed. Check your connection and try again.', done, total }; }
    return { status: part === 1 ? 'complete' : 'installing', phase, message: '', done, total };
  },
  bootstrap_stretch: () => innerHeight, // the page is the screen: a low one opens the voices upwards
  bootstrap_open: () => { document.body.dataset.said = 'opened'; },
  bootstrap_quit: () => { document.body.dataset.said = 'quit'; },
  launch_checks: async ({ provider }) => {
    await new Promise(r => setTimeout(r, 900));
    const how = q.get(provider) ?? 'ok';
    return { installed: how === 'missing' || how === 'failed' ? how : 'ok', signedIn: how === 'ok' || how === 'signed_out' ? how : 'skipped', version: '1', installations: [] };
  },
};
(window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = { invoke: async (name: string, args = {}) => answers[name]?.(args) };
document.documentElement.style.background = 'linear-gradient(150deg,#7f9cb5,#c9b79a 55%,#7d8a63)';
const { markChecksPassed } = await import('@/firstLaunch/checks');
if (q.has('updated')) markChecksPassed();
await import('@/setup/main');
