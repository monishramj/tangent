import { plainError } from '../plainError';
import { useEffect, useState } from "react";
import Icon from "@/components/Icon";
import TextField from "@/components/ui/TextField";
import Select from "@/components/ui/Select";
import { hasGiphyKey, saveGiphyKey } from "@/media/giphy";
import { getVersion } from "@tauri-apps/api/app";
import { checkForUpdate, installUpdate } from "@/update";
import { askReport } from "@/report";
import { version } from "../../package.json";

import logo from "../../assets/tangent-icon.png";
import ShortcutsSection from "./settings/Shortcuts";
import Voices from "./settings/Voices";
import HowItWorks from "@/tour/HowItWorks";
import ModelSetting from "./settings/ModelSetting";
import FirstLaunch from "@/firstLaunch/FirstLaunch";
import ProviderSelect from "@/firstLaunch/ProviderSelect";
import { getChoice, setChoice, type ProviderName } from "@/llm/registry";
import { markChecksPassed, runLaunchChecks } from "@/firstLaunch/checks";
import { devMode, setDevMode } from "@/devlog";

import SizeSlider, { sizeLabel } from '@/components/SizeSlider';
import { GLASS_KEY, applyGlass, captionSize, uiZoom, useStepPreference } from '@/displayPreferences';
import { displayBinding, getBinding } from '@/keybinds';
import { CONFETTI_KEY } from '@/player/Confetti';
import { COURSE_PAGE_KEY, readCoursePage, type CoursePage } from './coursePage';

const sections = ["General", "Setup", "Voice", "Playback", "Keyboard shortcuts", "How it works", "Updates & About", "Developer"] as const;
const speeds = [0.75, 1, 1.25, 1.5, 1.75, 2];
function read(key: string, fallback: string) {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}

export default function Settings({ onBack }: { onBack: () => void }) {
  const [section, setSection] = useState<typeof sections[number]>("General");
  const [speed, setSpeed] = useState(() => { const value = read('tangent.speed', '1'); return speeds.includes(Number(value)) ? value : '1'; });
  const [cc, setCc] = useState(() => read('tangent.cc', 'on') !== 'off');
  const [confetti, setConfetti] = useState(() => read(CONFETTI_KEY, 'on') !== 'off');
  const [glass, setGlass] = useState(() => read(GLASS_KEY, 'on') !== 'off');
  const zoom = useStepPreference(uiZoom), captions = useStepPreference(captionSize);
  const [coursePage, setCoursePage] = useState(readCoursePage);
  const [error, setError] = useState('');
  const save = (key: string, value: string) => {
    try { localStorage.setItem(key, value); setError(''); return true; }
    catch { setError("Couldn't save settings on this computer."); return false; }
  };
  return <div className="tl-page"><div className="tl-settings">
    <div className="tl-settings-head"><button type="button" className="tl-icon-button" aria-label="Back" title="Back" onClick={onBack}><Icon icon="back" size={22} /></button><h1>Settings</h1></div>
    <nav className="tl-settings-nav" aria-label="Settings sections">{sections.map(name => <button type="button" key={name} aria-current={section === name ? 'page' : undefined} aria-controls={`settings-${sections.indexOf(name)}`} onClick={() => setSection(name)}>{name}</button>)}</nav>
    {error && <p className="tl-error" role="alert">{error}</p>}
    <div id="settings-0" hidden={section !== 'General'}>
      <div className="tl-box"><label className="tl-setting-row" htmlFor="course-page"><span>Course page<small>How a course opens: as the chalk map, or as a plain list of lessons.</small></span><Select id="course-page" aria-label="Course page" value={coursePage} onChange={e => {
        const value = e.target.value as CoursePage;
        if (save(COURSE_PAGE_KEY, value)) setCoursePage(value);
      }}><option value="map">Course map</option><option value="playlist">Playlist</option></Select></label>
        <label className="tl-setting-row" htmlFor="glass"><span>Frosted glass<small>Blur behind menus, sheets and the player's buttons. Turns itself off if videos run slowly.</small></span><Switch id="glass" checked={glass} onChange={on => { if (save(GLASS_KEY, on ? 'on' : 'off')) { setGlass(on); applyGlass(); } }} /></label></div>
      <h2>Size</h2><div className="tl-box">
        <div className="tl-setting-row"><span>Whole app<small>{sizeLabel(uiZoom, zoom)}. Also {displayBinding(getBinding('zoomIn')[0] ?? '')} and {displayBinding(getBinding('zoomOut')[0] ?? '')}.</small></span><SizeSlider label="Whole app" size={uiZoom} /></div>
        <div className="tl-setting-row"><span>Subtitles<small>{sizeLabel(captionSize, captions)}</small></span><SizeSlider label="Subtitles" size={captionSize} /></div>
      </div>
      <h2>AI</h2><ProviderSetting /><GiphySetting /></div>
    <div id="settings-1" hidden={section !== 'Setup'}>{section === 'Setup' && <FirstLaunch heading="h2" onContinue={() => { try { markChecksPassed(); } catch { /* already in the app */ } }} />}</div>
    <div id="settings-2" hidden={section !== 'Voice'}>{section === 'Voice' && <Voices />}</div>
    <div id="settings-3" hidden={section !== 'Playback'}><section className="tl-box" aria-label="Playback">
      <label className="tl-setting-row" htmlFor="default-speed"><span>Speed<small>Used when a video opens.</small></span><Select id="default-speed" value={speed} onChange={e => { if (save('tangent.speed', e.target.value)) setSpeed(e.target.value); }}>{speeds.map(s => <option key={s} value={s}>{s === 1 ? 'Normal' : `${s}×`}</option>)}</Select></label>
      <label className="tl-setting-row" htmlFor="default-cc"><span>Captions<small>Show the narration while watching.</small></span><Switch id="default-cc" checked={cc} onChange={on => { if (save('tangent.cc', on ? 'on' : 'off')) setCc(on); }} /></label>
      <label className="tl-setting-row" htmlFor="confetti"><span>Confetti<small>When you finish a video.</small></span><Switch id="confetti" checked={confetti} onChange={on => { if (save(CONFETTI_KEY, on ? 'on' : 'off')) setConfetti(on); }} /></label>
    </section></div>
    <div id="settings-4" hidden={section !== 'Keyboard shortcuts'}><ShortcutsSection /></div>
    <div id="settings-5" hidden={section !== 'How it works'}>{section === 'How it works' && <HowItWorks />}</div>
    <div id="settings-6" hidden={section !== 'Updates & About'}><Updates /></div>
    <div id="settings-7" hidden={section !== 'Developer'}><DeveloperSetting /></div>
  </div></div>;
}

const Switch = ({ id, checked, disabled, onChange }: { id: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) =>
  <input id={id} type="checkbox" role="switch" className="tl-switch" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />;

function ProviderSetting() {
  const [provider, setProvider] = useState(getChoice);
  const [installations, setInstallations] = useState<ProviderName[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let live = true;
    void runLaunchChecks().then(result => { if (live) setInstallations(result?.installations); }).catch(() => {});
    return () => { live = false; };
  }, []);
  const change = (name: ProviderName) => {
    try { setChoice(name); setProvider(name); setError(""); }
    catch { setError("Couldn't save the AI provider on this computer."); }
  };
  return <div className="tl-box">
    <ProviderSelect value={provider} onChange={change} installations={installations} />
    <ModelSetting provider={provider} />
    {error && <p role="alert">{error}</p>}
  </div>;
}

function GiphySetting() {
  const [has, setHas] = useState(hasGiphyKey);
  const [key, setKey] = useState("");
  const [msg, setMsg] = useState("");
  const save = async (value: string) => {
    try {
      await saveGiphyKey(value);
      setHas(!!value); setKey(""); setMsg(value ? "Saved." : "Removed.");
    } catch (e) { setMsg(`Couldn't save: ${e}`); }
  };
  return (
    <section aria-label="Reaction gifs">
      <h2>Reaction gifs</h2>
      <form className="tl-box" onSubmit={e => { e.preventDefault(); if (key.trim()) void save(key.trim()); }}>
        <div className="tl-setting-row"><span>GIPHY key<small>{has ? "On. Videos can use reaction gifs." : "Off. Add a free key to put reaction gifs into videos."}</small></span>
          <TextField aria-label="GIPHY API key" type="password" value={key} onChange={e => { setKey(e.target.value); setMsg(""); }} placeholder={has ? "Replace key" : "Paste your key"} />
          <button type="submit" className="tl-quiet" disabled={!key.trim()}>Save</button>
          {has && <button type="button" onClick={() => void save("")} className="tl-text-button">Remove key</button>}</div>
      </form>
      <p className="tl-hint">Get a key at developers.giphy.com. It's stored only on this computer, in a file only you can read.</p>
      {msg && <p role="status" className="tl-hint">{msg}</p>}
    </section>
  );
}

function DeveloperSetting() {
  const desktop = '__TAURI_INTERNALS__' in window;
  const [on, setOn] = useState(false);
  const [path, setPath] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { if (desktop) void devMode().then(([value, p]) => { setOn(value); setPath(p); }).catch(() => {}); }, [desktop]);
  const toggle = async (value: boolean) => {
    try { await setDevMode(value); setOn(value); setError(''); }
    catch (e) { setError(`Couldn't change developer mode. ${plainError(e)}`); }
  };
  return <section aria-label="Developer">
    <div className="tl-box"><label className="tl-setting-row" htmlFor="dev-mode"><span>Developer mode<small>Adds a Dev tab on the right edge, where you can change prompts and settings, edit the scene on screen, and read AI calls and the log. Also writes a log file.</small></span>
      <Switch id="dev-mode" checked={on} disabled={!desktop} onChange={value => void toggle(value)} /></label></div>
    {on && path && <p className="tl-hint">Log: <code className="select-all">{path}</code> (Python errors start logging after the next relaunch).</p>}
    {error && <p role="alert" className="tl-error">{error}</p>}
  </section>;
}

function Updates() {
  const desktop = '__TAURI_INTERNALS__' in window;
  const [currentVersion, setCurrentVersion] = useState(version);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [available, setAvailable] = useState('');
  const [state, setState] = useState<'idle' | 'checking' | 'current' | 'available' | 'installing' | 'restarting'>('idle');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!desktop) return;
    let live = true;
    void getVersion().then(value => { if (live) setCurrentVersion(value); })
      .catch(e => { if (live) setError(`Couldn't read the app version. ${plainError(e)}`); });
    return () => { live = false; };
  }, [desktop]);
  const check = async () => {
    setState('checking'); setError('');
    try {
      const update = await checkForUpdate();
      setAvailable(update?.version ?? ''); setState(update ? 'available' : 'current'); setLastChecked(new Date());
    } catch (e) { setState('idle'); setError(`Couldn't check for updates. ${plainError(e)}`); }
  };
  const install = async () => {
    setState('installing'); setError('');
    try { setState(await installUpdate() ? 'restarting' : 'available'); }
    catch (e) { setState('available'); setError(`Couldn't install the update. ${plainError(e)}`); }
  };
  const busy = state === 'checking' || state === 'installing' || state === 'restarting';
  return <section aria-label="Updates & About">
    <div className="tl-box tl-about"><img src={logo} alt="Tangent logo" /><div><h2>Tangent</h2><p>Version {currentVersion}</p></div></div>
    {desktop ? <div className="tl-box">
      <div className="tl-setting-row"><span><span role="status">{state === 'checking' ? 'Checking for updates…' : state === 'current' ? 'Tangent is up to date.' : state === 'installing' ? 'Installing update…' : state === 'restarting' ? 'Restarting…' : available ? `Tangent ${available} is available.` : 'Check for the latest version of Tangent.'}</span>
        <small>{lastChecked ? <>Last checked <time dateTime={lastChecked.toISOString()}>{lastChecked.toLocaleString()}</time></> : 'Not checked yet this visit.'}</small></span>
        <button type="button" className="tl-quiet" disabled={busy} onClick={() => void check()}>Check for updates</button>
        {available && <button type="button" className="tl-primary" disabled={busy} onClick={() => void install()}>Install and restart</button>}
      </div>
      {error && <p role="alert">{error}</p>}
    </div> : <p className="tl-hint">Updates are available in the installed app</p>}
    <div className="tl-box"><div className="tl-setting-row"><span>Something not working?<small>Say what happened. You see everything that is sent.</small></span>
      <button type="button" className="tl-quiet" onClick={askReport}>Report a problem</button></div></div>
  </section>;
}
