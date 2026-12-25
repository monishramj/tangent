import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { listen } from '@tauri-apps/api/event';
import Icon from '@/components/Icon';
import { traced } from '@/devlog';
import { plainError } from '@/plainError';
import { VOICES, reader, speakersOf, voiceNames, voiceSize as size, type VoiceName as Name } from '@/voices';

type Voice = { name: Name; speaker?: string; fits: boolean; ready: boolean; size: number; disk: number };
type Status = { using: Name; best: Name; voices: Voice[]; old: number };

const samples = import.meta.glob<string>('../../assets/voices/*-lesson.mp3', { eager: true, import: 'default', query: '?url' });
const call = (method: string, params: { name?: string; speaker?: string } = {}, signal?: AbortSignal) =>
  // A slow connection may be silent for a while; every piece that arrives starts the limit anew.
  traced<Status>('sidecar_call', method, { method, params }, signal);

// A download goes on when Settings is closed, so it is kept outside the page.
type Job = { name: Name; done: number; stop: AbortController } | null;
let job: Job = null, failed = '';
let last: Status | undefined; // a running download holds the line, so a reopened page starts from what was known
const watchers = new Set<() => void>();
const setJob = (next: Job, error = '') => { job = next; failed = error; watchers.forEach(w => w()); };
const watch = (w: () => void) => { watchers.add(w); return () => { watchers.delete(w); }; };
async function download(name: Name) {
  if (job) return;
  const stop = new AbortController();
  setJob({ name, done: 0, stop });
  let unlisten: (() => void) | undefined, error = '';
  try {
    unlisten = await listen<{ done: number }>('voice-progress', ({ payload }) => { if (job?.stop === stop) setJob({ ...job, done: payload.done }); });
    await call('voice_download', { name }, stop.signal);
  } catch (e) { if (!stop.signal.aborted) error = `Couldn't download ${VOICES[name].title}. ${plainError(e)} Press Download to carry on from where it was.`; }
  finally { unlisten?.(); setJob(null, error); }
}

const rank = (v: Voice, using: Name) => v.name === using ? 0 : v.ready ? 1 : v.fits ? 2 : 3;

export default function Voices() {
  const desktop = '__TAURI_INTERNALS__' in window;
  const running = useSyncExternalStore(watch, () => job), problem = useSyncExternalStore(watch, () => failed);
  const [status, show] = useState(last);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<Name | 'old'>();
  const [playing, setPlaying] = useState<Name>();
  const [open, setOpen] = useState<Name>();
  const audio = useRef<HTMLAudioElement>(null);

  const setStatus = (s: Status) => { last = s; show(s); };
  const idle = !running;
  useEffect(() => { // also after a download, whichever way it ended
    if (!desktop || !idle) return;
    let live = true;
    call('voice_status').then(s => { if (live) setStatus(s); }, e => { if (live) setError(`Couldn't look up the voices. ${plainError(e)}`); });
    return () => { live = false; };
  }, [desktop, idle]);

  const change = async (method: string, name: string, speaker?: string) => {
    setBusy(true); setError('');
    try { setStatus(await call(method, speaker ? { name, speaker } : { name })); setAsking(undefined); }
    catch (e) { setError(plainError(e)); }
    finally { setBusy(false); }
  };
  const play = (name: Name, speaker?: string, again = false) => {
    const player = audio.current!;
    if (playing === name && !again) { player.pause(); return; }
    setPlaying(name);
    // As a blob: WebKit asks for media in ranges, which the app's own files are not served in.
    void fetch(samples[`../../assets/voices/${reader(name, speaker)}-lesson.mp3`]).then(r => r.blob()).then(blob => {
      URL.revokeObjectURL(player.src);
      player.src = URL.createObjectURL(blob);
      return player.play();
    }).catch(() => setPlaying(undefined));
  };
  const about = (v: Voice) => {
    if (running?.name === v.name) return `Downloading, ${size(running.done)} of ${size(v.size)}. Tangent switches to it when it's done.`;
    if (!v.fits) return `Needs ${VOICES[v.name].needs ?? 'another computer'}.${v.disk ? ` Its files take ${size(v.disk)}.` : ''}`;
    return `${VOICES[v.name].about}. ${v.ready ? `Takes ${size(v.disk)}.` : `${size(v.size)} to download.`}`;
  };
  const confirm = (name: Name | 'old', title: string, text: string) => asking === name &&
    <div className="tl-confirm" role="group" aria-label={`Delete ${title}`}><span>{text}</span>
      <button type="button" className="tl-primary" disabled={busy} onClick={() => void change('voice_delete', name)}>Delete</button>
      <button type="button" className="tl-text-button" disabled={busy} onClick={() => setAsking(undefined)}>Keep</button></div>;

  const list: Voice[] = status ? [...status.voices] : voiceNames.map(name => ({ name, fits: true, ready: false, size: 0, disk: 0 }));
  // The voice in use, then those that are here, then the rest. Settled when the page opens, so a row never jumps away under a click.
  const order = useRef<Name[]>(undefined);
  if (status) order.current ??= [...list].sort((a, b) => rank(a, status.using) - rank(b, status.using)).map(v => v.name);
  if (order.current) list.sort((a, b) => order.current!.indexOf(a.name) - order.current!.indexOf(b.name));
  const total = status ? status.voices.reduce((sum, v) => sum + v.disk, status.old) : 0;
  return <section aria-label="Voice">
    <audio ref={audio} onPause={() => setPlaying(undefined)} />
    <div className="tl-box tl-voices">{list.map(v => {
      const { title } = VOICES[v.name], using = status?.using === v.name, loading = running?.name === v.name, speakers = speakersOf(v.name);
      const speaker = v.speaker ?? speakers[0][0], shown = open === v.name;
      const say = (id: string) => { play(v.name, id, true); void change('voice_speaker', v.name, id); };
      return <div key={v.name}>
        <div className="tl-setting-row tl-voice">
          <button type="button" className="tl-icon-button tl-filled" aria-label={`${playing === v.name ? 'Stop' : 'Listen to'} ${title}`} onClick={() => play(v.name, speaker)}><Icon icon={playing === v.name ? 'pause' : 'play'} size={18} /></button>
          <span><b>{title}{status?.best === v.name && <em>Best for this computer</em>}</b><small>{status ? about(v) : `${VOICES[v.name].about}.`}</small>
            {loading && status && <progress className="tl-bar" aria-label={`Downloading ${title}`} value={running.done} max={v.size} />}</span>
          {status && <>{loading ? <button type="button" className="tl-quiet" onClick={() => running.stop.abort()}>Stop</button>
            : using && v.ready ? <span className="tl-inuse" role="status">In use</span>
            : v.fits && <button type="button" className="tl-quiet" disabled={busy || !!running} aria-label={v.ready ? `Use ${title}` : `Download ${title}`} onClick={() => v.ready ? void change('voice_use', v.name) : void download(v.name)}>{v.ready ? 'Use' : 'Download'}</button>}
            <button type="button" className="tl-icon-button tl-voice-open" aria-label={`${title} settings`} aria-expanded={shown} onClick={() => setOpen(shown ? undefined : v.name)}><Icon icon="down" size={18} /></button></>}
        </div>
        {shown && <div className="tl-voice-more fade-in">
          <div className="tl-setting-row"><span>Speaker<small>{speaker !== speakers[0][0] && VOICES[v.name].othersNote || 'Who reads to you in this voice.'}</small></span>
            <div className="tl-chips" role="radiogroup" aria-label={`${title} speaker`}>{speakers.map(([id, label]) => <button type="button" role="radio" key={id} aria-checked={speaker === id} disabled={busy || !!running} onClick={() => say(id)}>{label}</button>)}</div></div>
          <div className="tl-setting-row"><span>Files<small>{!v.disk ? 'Not on this computer yet.' : using ? "The voice in use can't be deleted." : `Deleting them frees ${size(v.disk)}.`}</small></span>
            {v.disk > 0 && !using && <button type="button" className="tl-text-button" disabled={busy || !!running} aria-label={`Delete ${title}`} onClick={() => setAsking(v.name)}>Delete</button>}</div>
          {confirm(v.name, title, `Delete ${title} and free ${size(v.disk)}? You can download it again.`)}
        </div>}
      </div>;
    })}
    {!!status?.old && <div>
      <div className="tl-setting-row"><span>Old voice<small>Left over from an earlier version of Tangent. Not used any more. Takes {size(status.old)}.</small></span>
        <button type="button" className="tl-text-button" disabled={busy || !!running} aria-label="Delete old voice" onClick={() => setAsking('old')}>Delete</button></div>
      {confirm('old', 'old voice', `Delete the old voice and free ${size(status.old)}?`)}
    </div>}</div>
    {(error || problem) && <p role="alert" className="tl-error">{error || problem}</p>}
    <p className="tl-hint">{desktop ? `New videos use the voice you pick. Videos you already have keep theirs.${total ? ` Voices take ${size(total)} on this computer.` : ''}` : 'Voices are available in the installed app.'}</p>
  </section>;
}
