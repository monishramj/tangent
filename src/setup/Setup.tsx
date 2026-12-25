import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { INSTALL, checksPassed, markChecksPassed, type LaunchChecks } from '@/firstLaunch/checks';
import { setChoice } from '@/llm/registry';
import logo from '@/logo.svg?raw';
import Ink from './Ink';
import Menu from '@/components/ui/Menu';
import { VOICES, reader, speakersOf, voiceNames, voiceSize, type VoiceName } from '@/voices';
import { arrowFocus } from '@/components/ui/ContextMenu';
import { mute, onSound, preload, sameWord, say, spoken, stop, time, type Reader } from './sound';

/** Mirrors `SetupInfo` and `Progress` in src-tauri/src/bootstrap.rs. Sizes are bytes. */
export type Info = { best: VoiceName; fits: Record<VoiceName, boolean>; sizes: Record<VoiceName, number>; tools: number; tuck: boolean };
export type Progress = { status: 'needed' | 'installing' | 'retrying' | 'failed' | 'cancelled' | 'complete'; phase: 'python' | 'packages' | 'voice'; message: string; done: number; total: number };

const HERE = /Mac/.test(navigator.userAgent) ? 'this Mac' : 'this computer';
/** Between the buttons and the menu that opens from them. */
const GAP = 8;
const STEPS = ['Welcome', 'How it works', 'Voice', 'Your AI', 'Download'];

type Shell = { step: number; far: number; go: (step: number) => void; voice: VoiceName; /** Who speaks in it. */ speaker: string; voiceReader: Reader; setVoice: (voice: VoiceName, speaker?: string) => void; info: Info; quiet: boolean; setQuiet: (on: boolean) => void; first: boolean };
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

/** Small bars that move with the voice while it talks. */
function Bars() {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => onSound((at, loud, line) => {
    box.current?.toggleAttribute('data-on', !!line);
    [...box.current?.children ?? []].forEach((bar, i) => { (bar as HTMLElement).style.transform = `scaleY(${line ? Math.max(.2, loud * (.65 + .35 * Math.sin(at * 14 + i * 2))) : .2})`; });
  }), []);
  return <span ref={box} className="su-bars" aria-hidden="true"><i /><i /><i /><i /></span>;
}
/** Two choices side by side; the red one is picked. */
function Pick<T extends string>({ label, items, value, onChange }: { label: string; items: { id: T; name: string; note: string }[]; value: T; onChange: (id: T) => void }) {
  return <div className="su-pick" role="radiogroup" aria-label={label} style={{ '--at': items.findIndex(i => i.id === value) } as React.CSSProperties}>
    {items.map(item => <button type="button" role="radio" key={item.id} aria-checked={item.id === value} onClick={() => { if (item.id !== value) onChange(item.id); }}>
      <b>{item.name}</b><small>{item.note}</small></button>)}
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
  const { go, voiceReader: voice } = useContext(Shell);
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
  const { go, voice, speaker, voiceReader, setVoice, info } = useContext(Shell);
  const [caption, setCaption] = useState(''), [open, setOpen] = useState(false), label = speakersOf(voice).find(([id]) => id === speaker)![1];
  const ball = useRef<HTMLDivElement>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const speak = useCallback((name: Reader, from = 0) => {
    clearTimeout(timer.current);
    say(name, 'lesson', {
      throw: () => setCaption('Throw a ball straight up.'), it: () => setCaption('It slows down, stops for just a moment,'), and: () => setCaption('and falls back into your hand.'),
    }, () => { timer.current = setTimeout(() => speak(name), 1300); }, from);
  }, []);
  const start = useRef(voiceReader);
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
  const read = (name: VoiceName, who?: string) => { // goes on at the same word, so two voices are easy to compare
    const next = reader(name, who) as Reader, at = time();
    setVoice(name, who); speak(next, at ? sameWord(voiceReader, next, 'lesson', at) : 0);
  };
  const tooBig = (name: VoiceName) => !info.fits[name];
  const note = (name: VoiceName) => tooBig(name) ? `Too big for ${HERE}` : `${name === info.best ? `Best for ${HERE}, ` : ''}${voiceSize(info.sizes[name])}`;
  const rank = (name: VoiceName) => name === info.best ? 0 : tooBig(name) ? 2 : 1, names = [...voiceNames].sort((a, b) => rank(a) - rank(b));
  // The menu opens down, over the desktop: the window grows for it and shrinks again after. Up only where the screen has no room for it.
  const list = useRef<HTMLDivElement>(null), [way, setWay] = useState<'down' | 'up'>();
  useLayoutEffect(() => {
    if (!open) return;
    let live = true;
    const menu = list.current!.parentElement!, need = menu.offsetHeight, from = menu.parentElement!.closest('.su-pill')!.getBoundingClientRect().bottom + GAP;
    const settle = (height: number) => { if (!live) return; const room = height - from - 12, down = room >= Math.min(need, 240); if (down) menu.style.maxHeight = `${Math.min(330, room)}px`; setWay(down ? 'down' : 'up'); };
    void invoke<number>('bootstrap_stretch', { height: from + need + 48 }).then(settle, () => settle(0));
    return () => { live = false; setWay(undefined); void invoke('bootstrap_stretch', { height: 0 }).catch(() => {}); };
  }, [open]);
  // However long the list is, the picked voice and its speakers are in view.
  useEffect(() => { if (way) list.current!.querySelector('[data-on]')?.scrollIntoView?.({ block: 'nearest' }); }, [way, voice]);
  const chips = (name: VoiceName) => <div className="su-chips" role="radiogroup" aria-label={`${VOICES[name].title} speaker`}>{speakersOf(name).map(([id, label]) =>
    <button type="button" role="radio" key={id} aria-checked={speaker === id} onClick={() => read(name, id)}>{label}</button>)}</div>;
  return <Board title="Pick the voice that reads to you" picture={<div className="su-scene"><div className="su-throw"><Ink name="throw" width={460} ms={1300} /><div ref={ball}><Ink name="ball" width={42} ms={200} delay={900} /></div></div></div>} caption={caption && <Said>{caption}</Said>}>
    <Menu form above={way === 'up'} open={open} onOpenChange={setOpen} label={`Voice: ${VOICES[voice].title}, ${label}`} menuLabel="Voices" triggerClassName="su-voice"
      trigger={<><span><b>{VOICES[voice].title}<Bars /></b><small>{label}. {note(voice)}</small></span><svg viewBox="0 0 18 18" aria-hidden="true"><path d="M4.5 7 9 11.5 13.5 7" /></svg></>}>
      <div ref={list} data-way={way} className="su-voices" role="radiogroup" aria-label="Voices" onKeyDown={e => arrowFocus(e, 'button')}>{names.map(name => <div key={name} data-on={name === voice || undefined}>
        <button type="button" role="radio" aria-checked={name === voice} onClick={() => { if (name !== voice) read(name); }}><span><b>{VOICES[name].title}</b><small>{VOICES[name].about}</small></span><small>{note(name)}</small></button>
        {name === voice && chips(name)}</div>)}</div>
    </Menu>
    <button type="button" className="su-main" disabled={tooBig(voice)} onClick={() => go(3)}>Use this voice</button>
  </Board>;
}

type Ai = 'claude' | 'codex';
const AIS: Record<Ai, string> = { claude: 'Claude Code', codex: 'Codex' };
type Found = 'looking' | 'ok' | 'missing' | 'signed_out' | 'unknown';
const found = (r: LaunchChecks): Found => r.installed === 'missing' ? 'missing' : r.installed !== 'ok' ? 'unknown' : r.signedIn === 'ok' ? 'ok' : r.signedIn === 'signed_out' ? 'signed_out' : 'unknown';

function ConnectAi() {
  const { go, voiceReader: voice } = useContext(Shell);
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
  : p.phase === 'voice' ? `Getting the voice${voice ? `, ${VOICES[voice].title}` : ''}` : 'Getting the tools that read your textbook';

/** `voice` is missing after an update: the voice stays as it is, and the app opens by itself. */
function Download({ voice, speaker }: { voice?: VoiceName; speaker?: string }) {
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
    invoke('bootstrap_start', { voice: voice ?? null, speaker: voice ? speaker : null }).then(poll, e => { if (live) setError(String(e)); });
    return () => { live = false; clearTimeout(timer); };
  }, [voice, speaker, take, open]);
  const ready = p.status === 'complete', failed = !!error || p.status === 'failed' || p.status === 'cancelled';
  const part = p.total ? p.done / p.total : 0, amount = p.total ? `${(p.done / 1e9).toFixed(1)} of ${voiceSize(p.total)}` : `About ${voiceSize(info.tools + (voice ? info.sizes[voice] : 0))}`;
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
  const [step, setStep] = useState(updated ? 4 : 0), [far, setFar] = useState(step), [picked, setPicked] = useState<{ voice: VoiceName; speaker: string }>(() => ({ voice: info.best, speaker: speakersOf(info.best)[0][0] })), [quiet, setQuiet] = useState(false), [first, setFirst] = useState(true);
  useEffect(() => { if (!updated) preload(info.best); }, [updated, info.best]);
  useEffect(() => mute(quiet), [quiet]);
  // Return goes on, as in any setup.
  useEffect(() => {
    const go = (e: KeyboardEvent) => { if (e.key === 'Enter' && !(e.target as Element).closest('button')) document.querySelector<HTMLButtonElement>('.su-main:enabled')?.click(); };
    window.addEventListener('keydown', go);
    return () => window.removeEventListener('keydown', go);
  }, []);
  const go = (next: number) => { setFirst(false); setStep(next); setFar(f => Math.max(f, next)); };
  const { voice, speaker } = picked, setVoice = (name: VoiceName, who = speakersOf(name)[0][0]) => setPicked({ voice: name, speaker: who });
  return <Shell.Provider value={{ step, far, go, voice, speaker, voiceReader: reader(voice, speaker) as Reader, setVoice, info, quiet, setQuiet, first }}>
    {[<Welcome />, <HowItWorks />, <PickVoice />, <ConnectAi />, <Download voice={updated ? undefined : voice} speaker={speaker} />][step]}
  </Shell.Provider>;
}
