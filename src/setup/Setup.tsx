import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { INSTALL, checksPassed, markChecksPassed, type LaunchChecks } from '@/firstLaunch/checks';
import { setChoice } from '@/llm/registry';
import logo from '@/logo.svg?raw';
import Ink from './Ink';
import { mute, onSound, preload, sameWord, say, spoken, stop, time, type VoiceName } from './sound';

/** Mirrors `SetupInfo` and `Progress` in src-tauri/src/bootstrap.rs. Sizes are bytes. */
export type Info = { best: VoiceName; caramel: boolean; sizes: Record<VoiceName, number>; tools: number; tuck: boolean };
export type Progress = { status: 'needed' | 'installing' | 'retrying' | 'failed' | 'cancelled' | 'complete'; phase: 'python' | 'packages' | 'voice'; message: string; done: number; total: number };

const VOICES: Record<VoiceName, string> = { caramel: 'Caramel', neutts: 'NeuTTS Mini' };
const HERE = /Mac/.test(navigator.userAgent) ? 'this Mac' : 'this computer';
const size = (bytes: number) => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
const STEPS = ['Welcome', 'How it works', 'Voice', 'Your AI', 'Download'];

type Shell = { step: number; far: number; go: (step: number) => void; voice: VoiceName; setVoice: (voice: VoiceName) => void; info: Info; quiet: boolean; setQuiet: (on: boolean) => void; first: boolean };
const Shell = createContext<Shell>(null!);

/** The board, and the pill of buttons that floats under it. */
function Board({ title, picture, caption, children }: { title?: string; picture: ReactNode; caption: ReactNode; children: ReactNode }) {
  const { step, far, go, quiet, setQuiet, first } = useContext(Shell), drag = { 'data-tauri-drag-region': true };
  return <div className="su" data-first={first || undefined}>
    <main className="su-board" {...drag}>
      <button type="button" className="su-corner su-quit" aria-label="Quit setup" title="Quit setup" onClick={() => void invoke('bootstrap_quit')}><svg viewBox="0 0 18 18"><path d="M5 5l8 8M13 5l-8 8" /></svg></button>
      <button type="button" className="su-corner su-sound" aria-label={quiet ? 'Turn sound on' : 'Turn sound off'} title={quiet ? 'Turn sound on' : 'Turn sound off'} onClick={() => setQuiet(!quiet)}>
        <svg viewBox="0 0 18 18"><path d="M2.5 7v4h2.6L9 14.2V3.8L5.1 7z" /><path d={quiet ? 'M12 7l4 4M16 7l-4 4' : 'M11.8 6.8q1.5 2.2 0 4.4M14 5q2.8 4 0 8'} /></svg></button>
      {title && <h1 className="su-title" {...drag}>{title}</h1>}
      <div className="su-picture" {...drag}>{picture}</div>
      <div className="su-caption" aria-live="polite" {...drag}>{caption}</div>
      <nav className="su-dots" aria-label="Setup steps">{STEPS.map((name, i) => <button type="button" key={name} aria-label={name} aria-current={i === step ? 'step' : undefined} disabled={i > far || far === 4} onClick={() => go(i)} />)}</nav>
    </main>
    <div className="su-pill">{children}</div>
  </div>;
}

/** Two choices side by side; the red one is picked. `speaks` shows small bars while the voice talks. */
function Pick<T extends string>({ label, items, value, onChange, speaks }: { label: string; items: { id: T; name: string; note: string }[]; value: T; onChange: (id: T) => void; speaks?: boolean }) {
  const bars = useRef<HTMLDivElement>(null);
  useEffect(() => speaks ? onSound((at, loud, line) => bars.current?.querySelectorAll<HTMLElement>('.su-bars').forEach(box => {
    box.toggleAttribute('data-on', !!line);
    [...box.children].forEach((bar, i) => { (bar as HTMLElement).style.transform = `scaleY(${line ? Math.max(.2, loud * (.65 + .35 * Math.sin(at * 14 + i * 2))) : .2})`; });
  })) : undefined, [speaks]);
  return <div ref={bars} className="su-pick" role="radiogroup" aria-label={label} style={{ '--at': items.findIndex(i => i.id === value) } as React.CSSProperties}>
    {items.map(item => <button type="button" role="radio" key={item.id} aria-checked={item.id === value} onClick={() => { if (item.id !== value) onChange(item.id); }}>
      <b>{item.name}{speaks && <span className="su-bars" aria-hidden="true"><i /><i /><i /><i /></span>}</b><small>{item.note}</small></button>)}
  </div>;
}
const Said = ({ children }: { children: ReactNode }) => <p key={String(children)} className="su-said">{children}</p>;

function Welcome() {
  const { go } = useContext(Shell);
  return <Board picture={<div className="su-logo" dangerouslySetInnerHTML={{ __html: logo }} />} caption={<div className="su-hello"><h1>Tangent</h1><p>Your textbook, explained in chalk.</p></div>}>
    <button type="button" className="su-main" onClick={() => go(1)}>Start</button>
  </Board>;
}

function HowItWorks() {
  const { go, voice } = useContext(Shell);
  const [take, setTake] = useState(0), [scene, setScene] = useState(0), [caption, setCaption] = useState(''), [done, setDone] = useState(false);
  useEffect(() => {
    setScene(0); setCaption(''); setDone(false);
    let timer = setTimeout(() => {
      setScene(1);
      say(voice, 'hello', {
        this: () => setCaption('This is Tangent.'),
        it: () => setCaption('It turns your textbook into short videos, and I read them to you.'),
        into: () => setScene(2),
      }, () => { timer = setTimeout(() => say(voice, 'how', {
        pick: () => { setScene(3); setCaption('Pick a section, and I’ll draw it while I explain it.'); },
        draw: () => setScene(4),
        if: () => setCaption('If you get lost, pause me and ask.'),
        lost: () => setScene(5),
      }, () => setDone(true)), 450); });
    }, 350);
    return () => { clearTimeout(timer); stop(); };
  }, [take, voice]);
  const at = (from: number, to: number) => ({ 'data-gone': scene < from || scene > to || undefined });
  return <Board picture={<div key={take}>
    <div className="su-scene" {...at(1, 2)}>{scene > 0 && <div className="su-left" data-alone={scene < 2 || undefined}><Ink name="book" width={250} /></div>}{scene > 1 && <div className="su-right"><Ink name="film" width={250} ms={1700} delay={250} /></div>}</div>
    <div className="su-scene" {...at(3, 4)}>{scene > 2 && <div className="su-left" data-alone={scene < 4 || undefined}><Ink name="list" width={192} ms={1100} /></div>}{scene > 3 && <div className="su-right"><Ink name="film" width={262} ms={1500} delay={200} /></div>}</div>
    <div className="su-scene" {...at(5, 5)}>{scene > 4 && <Ink name="ask" width={250} ms={1100} delay={120} />}</div>
  </div>} caption={caption && <Said>{caption}</Said>}>
    {done ? <><button type="button" className="su-side" onClick={() => setTake(take + 1)}>Again</button><button type="button" className="su-main" onClick={() => go(2)}>Continue</button></>
      : <button type="button" className="su-side" onClick={() => go(2)}>Skip</button>}
  </Board>;
}

function PickVoice() {
  const { go, voice, setVoice, info } = useContext(Shell);
  const [caption, setCaption] = useState('');
  const ball = useRef<HTMLDivElement>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const speak = useCallback((name: VoiceName, from = 0) => {
    clearTimeout(timer.current);
    say(name, 'lesson', {
      throw: () => setCaption('Throw a ball straight up.'), it: () => setCaption('It slows down, stops for just a moment,'), and: () => setCaption('and falls back into your hand.'),
    }, () => { timer.current = setTimeout(() => speak(name), 1300); }, from);
  }, []);
  const start = useRef(voice);
  useEffect(() => {
    timer.current = setTimeout(() => speak(start.current), 1000);
    // The ball leaves the hand on "up", hangs on "stops" and lands on "hand", whichever voice reads.
    const off = onSound((t, _, line, name) => {
      if (line !== 'lesson' || !name) return;
      const up = spoken(name, line, 'up').start - .32, top = spoken(name, line, 'stops').start + .12, fall = spoken(name, line, 'falls').start, land = spoken(name, line, 'hand').start + .12;
      const high = t <= up || t >= land ? 0 : t < top ? 1 - (1 - (t - up) / (top - up)) ** 2 : t <= fall ? 1 : 1 - ((t - fall) / (land - fall)) ** 2;
      ball.current!.style.transform = `translateY(${-134 * high}px)`;
    });
    return () => { off(); clearTimeout(timer.current); stop(); };
  }, [speak]);
  const change = (name: VoiceName) => { const from = voice, at = time(); setVoice(name); speak(name, at ? sameWord(from, name, 'lesson', at) : 0); };
  const tooBig = (name: VoiceName) => name === 'caramel' && !info.caramel;
  const order: VoiceName[] = info.best === 'caramel' ? ['caramel', 'neutts'] : ['neutts', 'caramel'];
  return <Board title="Pick the voice that reads to you" picture={<div className="su-scene"><div className="su-throw"><Ink name="throw" width={460} ms={1300} /><div ref={ball}><Ink name="ball" width={42} ms={200} delay={900} /></div></div></div>} caption={caption && <Said>{caption}</Said>}>
    <Pick label="Voice" speaks value={voice} onChange={change} items={order.map(id => ({ id, name: VOICES[id], note: id === info.best ? `Best for ${HERE}, ${size(info.sizes[id])}` : tooBig(id) ? `Too big for ${HERE}` : `Smaller, ${size(info.sizes[id])}` }))} />
    <button type="button" className="su-main" disabled={tooBig(voice)} onClick={() => go(3)}>Use this voice</button>
  </Board>;
}

type Ai = 'claude' | 'codex';
const AIS: Record<Ai, string> = { claude: 'Claude Code', codex: 'Codex' };
type Found = 'looking' | 'ok' | 'missing' | 'signed_out' | 'unknown';
const found = (r: LaunchChecks): Found => r.installed === 'missing' ? 'missing' : r.installed !== 'ok' ? 'unknown' : r.signedIn === 'ok' ? 'ok' : r.signedIn === 'signed_out' ? 'signed_out' : 'unknown';

function ConnectAi() {
  const { go, voice } = useContext(Shell);
  const [ai, setAi] = useState<Ai>('claude'), [state, setState] = useState<Record<Ai, Found>>({ claude: 'looking', codex: 'looking' });
  const touched = useRef(false), live = useRef(true), now = useRef(state);
  now.current = state;
  const look = useCallback((name: Ai) => {
    setState(s => ({ ...s, [name]: 'looking' }));
    return invoke<LaunchChecks>('launch_checks', { provider: name }).then(found, (): Found => 'unknown')
      .then(result => { if (live.current) setState(s => ({ ...s, [name]: result })); return result; });
  }, []);
  useEffect(() => {
    live.current = true;
    void Promise.all([look('claude'), look('codex')]).then(([claude, codex]) => { if (live.current && !touched.current && claude !== 'ok' && codex === 'ok') setAi('codex'); });
    const talk = setTimeout(() => say(voice, 'ai', {}), 500);
    // Back from the terminal or the browser: look again without being asked.
    const back = () => { for (const name of ['claude', 'codex'] as const) if (now.current[name] === 'missing' || now.current[name] === 'signed_out') void look(name); };
    window.addEventListener('focus', back);
    return () => { live.current = false; clearTimeout(talk); stop(); window.removeEventListener('focus', back); };
  }, [look, voice]);
  const status = state[ai], ok = status === 'ok', name = AIS[ai];
  const again = <button type="button" className="su-link" onClick={() => void look(ai)}>Check again</button>;
  const next = () => {
    if (ok) try { setChoice(ai); markChecksPassed(); } catch { /* the app asks again */ }
    go(4);
  };
  return <Board title="Connect the AI that writes your lessons" picture={<div className="su-scene"><div className="su-plug" data-in={ok || undefined}><div><Ink name="plug" width={260} ms={700} delay={200} /></div><div><Ink name="socket" width={260} ms={700} delay={500} /></div></div></div>}
    caption={<div key={ai + status} className="su-said su-small">{{
      looking: <>Looking for {name} on {HERE}…</>,
      ok: <><b>Connected.</b> No API key needed, it uses the plan you already pay for.</>,
      signed_out: <>Not signed in. Open a terminal, run <code>{ai}</code> and log in. {again}</>,
      missing: <>{name} isn’t installed on {HERE}. <button type="button" className="su-link" onClick={() => void invoke('open_link', { url: INSTALL[ai] }).catch(() => {})}>How to install it</button> {again}</>,
      unknown: <>{name} didn’t answer. {again}</>,
    }[status]}</div>}>
    <Pick label="AI" value={ai} onChange={id => { touched.current = true; setAi(id); }} items={[{ id: 'claude', name: AIS.claude, note: 'Your Claude plan' }, { id: 'codex', name: AIS.codex, note: 'Your ChatGPT plan' }]} />
    {ok || status === 'looking' ? <button type="button" className="su-main" disabled={!ok} onClick={next}>Continue</button>
      : <button type="button" className="su-side" onClick={next}>Do this later</button>}
  </Board>;
}

const words = (p: Progress, voice?: VoiceName) => p.status === 'retrying' ? 'The connection dropped. Trying again'
  : p.phase === 'voice' ? `Getting the voice${voice ? `, ${VOICES[voice]}` : ''}` : 'Getting the tools that read your textbook';

/** `voice` is missing after an update: the voice stays as it is, and the app opens by itself. */
function Download({ voice }: { voice?: VoiceName }) {
  const { info } = useContext(Shell);
  const [p, setP] = useState<Progress>({ status: 'needed', phase: 'python', message: '', done: 0, total: 0 });
  const [away, setAway] = useState<'no' | 'leaving' | 'yes'>('no'), [take, setTake] = useState(0), [error, setError] = useState('');
  const open = useCallback(() => invoke('bootstrap_open').catch(e => setError(String(e))), []);
  useEffect(() => {
    let live = true, timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const next = await invoke<Progress>('bootstrap_status');
        if (!live) return;
        setP(next);
        if (next.status === 'complete' && !voice) void open();
        if (['complete', 'failed', 'cancelled'].includes(next.status)) return;
      } catch { /* asked again below */ }
      if (live) timer = setTimeout(poll, 400);
    };
    setError('');
    invoke('bootstrap_start', { voice: voice ?? null }).then(poll, e => { if (live) setError(String(e)); });
    return () => { live = false; clearTimeout(timer); };
  }, [voice, take, open]);
  const ready = p.status === 'complete', failed = !!error || p.status === 'failed' || p.status === 'cancelled';
  const part = p.total ? p.done / p.total : 0, amount = p.total ? `${(p.done / 1e9).toFixed(1)} of ${size(p.total)}` : `About ${size(info.tools + (voice ? info.sizes[voice] : 0))}`;
  // The window shrinks to the pill and back; the board fades first, so nothing is seen being cut.
  const tuck = useCallback((on: boolean) => {
    setAway('leaving');
    setTimeout(() => void invoke('bootstrap_tuck', { on }).then(() => setAway(on ? 'yes' : 'no'), () => setAway('no')), on ? 240 : 120);
  }, []);
  useEffect(() => { if (away === 'yes' && (ready || failed)) tuck(false); }, [away, ready, failed, tuck]);
  if (away === 'yes') return <button type="button" className="su-tucked" onClick={() => tuck(false)} aria-label={`Setting up, ${amount}. Show setup`}>
    <svg viewBox="0 0 38 38" aria-hidden="true"><circle cx="19" cy="19" r="15" /><circle cx="19" cy="19" r="15" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - part} /></svg>
    <span>Setting up<small>{amount}</small></span></button>;
  return <div className="su-fade" data-out={away === 'leaving' || undefined}><Board title={voice || ready ? undefined : 'Tangent was updated'}
    picture={<div className="su-scene"><Ink name="board" width={470} progress={ready ? 1 : part} /></div>}
    caption={ready ? <div className="su-hello su-ready"><h1>Ready when you are</h1><p>Add a textbook and make your first video.</p></div>
      : failed ? <div className="su-said su-small" role="alert">{error || p.message}</div>
        : <div className="su-amount"><Said>{words(p, voice)}</Said><small>{amount}</small></div>}>
    {ready ? <button type="button" className="su-main" onClick={() => void open()}>Open Tangent</button>
      : failed ? <button type="button" className="su-main" onClick={() => setTake(take + 1)}>Try again</button>
        : info.tuck ? <button type="button" className="su-side" onClick={() => tuck(true)}>Tuck it away</button> : <span className="su-wait">You can leave this open</span>}
  </Board></div>;
}

export default function Setup({ info }: { info: Info }) {
  const updated = useState(checksPassed)[0];
  const [step, setStep] = useState(updated ? 4 : 0), [far, setFar] = useState(step), [voice, setVoice] = useState(info.best), [quiet, setQuiet] = useState(false), [first, setFirst] = useState(true);
  useEffect(() => { if (!updated) preload(); }, [updated]);
  useEffect(() => mute(quiet), [quiet]);
  // Return goes on, as in any setup.
  useEffect(() => {
    const go = (e: KeyboardEvent) => { if (e.key === 'Enter' && !(e.target as Element).closest('button')) document.querySelector<HTMLButtonElement>('.su-main:enabled')?.click(); };
    window.addEventListener('keydown', go);
    return () => window.removeEventListener('keydown', go);
  }, []);
  const go = (next: number) => { setFirst(false); setStep(next); setFar(f => Math.max(f, next)); };
  return <Shell.Provider value={{ step, far, go, voice, setVoice, info, quiet, setQuiet, first }}>
    {[<Welcome />, <HowItWorks />, <PickVoice />, <ConnectAi />, <Download voice={updated ? undefined : voice} />][step]}
  </Shell.Provider>;
}
