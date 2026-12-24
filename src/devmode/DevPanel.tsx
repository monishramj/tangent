// Developer panel: change prompts, settings and the scene on screen while the app runs. Only shown in developer mode.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Select from "@/components/ui/Select";
import useKeybinds from "@/hooks/useKeybinds";
import { devLogTail } from "@/devlog";
import { filmTools } from "@/film/inspect";
import type { FilmScene } from "@/film/types";
import { filmTex, remakeFilm } from "@/gen/film";
import { selectedProvider } from "@/llm/registry";
import { allCalls, clearCalls, subscribeCalls, type Call } from "./calls";
import { allKnobs, devOn, exportKnobs, importKnobs, isChanged, knobsVersion, knobValue, resetKnobs, setKnob, subscribeKnobs, type Knob } from "./knobs";
import { openScene, subscribeScene, type OpenScene } from "./scene";

const TABS = ["Variables", "Prompts", "Scene", "Calls", "Log"] as const;
type Tab = (typeof TABS)[number];
const WIDTH = 520;
const button = "rounded-md border border-line px-3 py-1.5 text-sm hover:bg-fg/10 disabled:opacity-40";
const area = "ui-field w-full resize-y font-mono !text-xs leading-relaxed";
/** The real message, not the friendly one the rest of the app shows. */
const reason = (e: unknown) => e instanceof Error ? e.message : String(e);
const seconds = (ms?: number) => ms === undefined ? "running" : `${(ms / 1000).toFixed(1)} s`;

export default function DevPanel() {
  const on = useSyncExternalStore(subscribeKnobs, devOn);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("Variables");
  useKeybinds({ devPanel: () => setOpen(o => !o) }, on, true);
  useEffect(() => {
    // The app shrinks beside the panel, so a film stays fully visible while it is edited.
    if (!on || !open) return;
    document.body.style.paddingRight = `min(${WIDTH}px, 50vw)`;
    return () => { document.body.style.paddingRight = ""; };
  }, [on, open]);
  if (!on) return null;
  if (!open) return <button type="button" onClick={() => setOpen(true)} title="Developer panel" className="fixed top-1/2 right-0 z-50 -translate-y-1/2 rounded-l-md border border-r-0 border-line bg-surface-2 px-1.5 py-3 text-xs text-subtle [writing-mode:vertical-rl] hover:text-fg">Dev</button>;
  return <aside aria-label="Developer panel" onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } }}
    className="fixed inset-y-0 right-0 z-50 flex flex-col border-l border-line bg-surface text-sm text-fg" style={{ width: `min(${WIDTH}px, 50vw)` }}>
    <div className="flex items-center gap-1 border-b border-line p-2">
      {TABS.map(name => <button key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)}
        className="rounded-md px-2.5 py-1.5 text-muted hover:bg-fg/10 aria-pressed:bg-surface-2 aria-pressed:text-fg">{name}</button>)}
      <button type="button" aria-label="Close developer panel" onClick={() => setOpen(false)} className="ml-auto px-3 py-1.5 text-muted hover:text-fg">Close</button>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      {tab === "Variables" && <Knobs prompts={false} />}
      {tab === "Prompts" && <Knobs prompts />}
      {tab === "Scene" && <Scene />}
      {tab === "Calls" && <Calls />}
      {tab === "Log" && <Log />}
    </div>
  </aside>;
}

function Knobs({ prompts }: { prompts: boolean }) {
  useSyncExternalStore(subscribeKnobs, knobsVersion);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const list = allKnobs().filter(k => (k.kind === "prompt") === prompts && `${k.group} ${k.label} ${k.id}`.toLowerCase().includes(search.toLowerCase()));
  const changed = allKnobs().filter(k => isChanged(k.id)).length;
  const run = (work: () => Promise<string> | string) => async () => { try { setMessage(await work()); } catch (e) { setMessage(reason(e)); } };
  return <div className="flex flex-col gap-4">
    <input type="search" aria-label="Search" placeholder="Search" value={search} onChange={e => setSearch(e.target.value)} className="ui-field w-full" />
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={button} disabled={!changed} onClick={run(async () => { await navigator.clipboard.writeText(exportKnobs()); return "Copied every change."; })}>Copy changes</button>
      <button type="button" className={button} onClick={run(async () => `Took over ${importKnobs(await navigator.clipboard.readText())} change(s).`)}>Paste changes</button>
      <button type="button" className={button} disabled={!changed} onClick={run(() => { if (!confirm(`Put all ${changed} changed variables and prompts back to normal?`)) return ""; resetKnobs(); return "Back to normal."; })}>Reset all</button>
      <span role="status" className="text-xs text-subtle">{message || (changed ? `${changed} changed` : "Nothing changed")}</span>
    </div>
    {[...new Set(list.map(k => k.group))].map(group => <section key={group} className="flex flex-col gap-3">
      {!prompts && <h3 className="mt-2 font-semibold">{group}</h3>}
      {list.filter(k => k.group === group).map(k => <Field key={k.id} knob={k} />)}
    </section>)}
    {!list.length && <p className="text-subtle">Nothing matches.</p>}
    {prompts && <p className="text-xs text-subtle">A changed prompt is used from the next AI call on. Use "Animate again" in Scene to try it on the scene you're watching.</p>}
  </div>;
}

/** Typing is saved after a short stop, so half-typed values are not used. */
function Field({ knob }: { knob: Knob }) {
  const value = knobValue(knob.id)!;
  const [draft, setDraft] = useState<string>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pending = useRef<() => void>(undefined);
  useEffect(() => () => { clearTimeout(timer.current); pending.current?.(); }, []);
  const type = (text: string) => {
    setDraft(text);
    clearTimeout(timer.current);
    pending.current = () => {
      pending.current = undefined;
      if (typeof knob.default !== "number") setKnob(knob.id, text);
      else if (text.trim() && Number.isFinite(Number(text))) setKnob(knob.id, Number(text));
    };
    timer.current = setTimeout(() => pending.current?.(), 400);
  };
  const leave = () => { clearTimeout(timer.current); pending.current?.(); setDraft(undefined); };
  const shown = draft ?? String(value), field = { id: knob.id, value: shown, onBlur: leave };
  const control = knob.kind === "prompt" ? <textarea {...field} rows={10} spellCheck={false} onChange={e => type(e.target.value)} className={area} />
    : typeof knob.default === "boolean" ? <input id={knob.id} type="checkbox" className="ui-checkbox" checked={value === true} onChange={e => setKnob(knob.id, e.target.checked)} />
    : knob.options ? <Select id={knob.id} value={String(value)} onChange={e => setKnob(knob.id, e.target.value)}>{knob.options.map(o => <option key={o}>{o}</option>)}</Select>
    : <input {...field} type={knob.kind === "colour" ? "color" : typeof knob.default === "number" ? "number" : "text"} min={knob.min} max={knob.max} step={knob.step ?? "any"}
        onChange={e => type(e.target.value)} className={`ui-field w-28 ${knob.kind === "colour" ? "!p-1" : ""}`} />;
  const changed = isChanged(knob.id);
  return <div className={knob.kind === "prompt" ? "flex flex-col gap-2" : "flex items-center justify-between gap-4"}>
    <div className="min-w-0">
      <label htmlFor={knob.id} className={changed ? "text-accent" : ""}>{knob.label}</label>
      {changed && <button type="button" className="ml-2 text-xs text-subtle underline hover:text-fg" onClick={() => { clearTimeout(timer.current); pending.current = undefined; setDraft(undefined); setKnob(knob.id, undefined); }}>
        reset{knob.kind === "prompt" ? "" : ` to ${String(knob.default)}`}</button>}
      {knob.help && <p className="text-xs text-subtle">{knob.help}</p>}
    </div>
    {control}
  </div>;
}

/** Text typed but not applied, kept per film: playback moving on to the next scene must not lose it. */
const drafts = new WeakMap<FilmScene, { id: number; sheet: string; art: string }>();
let nextDraft = 1;
function draftOf(film: FilmScene) {
  let draft = drafts.get(film);
  if (!draft) drafts.set(film, draft = { id: nextDraft++, sheet: film.sheet, art: film.art });
  return draft;
}

function Scene() {
  const scene = useSyncExternalStore(subscribeScene, openScene);
  return scene ? <SceneEditor key={draftOf(scene.film).id} scene={scene} /> : <p className="text-subtle">Open a chalk video. The scene you're watching shows up here.</p>;
}

function SceneEditor({ scene }: { scene: OpenScene }) {
  const { film } = scene;
  const draft = draftOf(film);
  const [sheet, setSheet] = useState(draft.sheet);
  const [art, setArt] = useState(draft.art);
  const [notes, setNotes] = useState<string[]>();
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    filmTools.inspect(film).then(found => { if (live.current) setNotes(found); }, e => { if (live.current) setNotes([reason(e)]); });
    return () => { live.current = false; };
  }, [film]);
  const typed = sheet !== film.sheet || art !== film.art;
  const run = (label: string, work: () => Promise<FilmScene | void>) => async () => {
    setBusy(label); setMessage("");
    try {
      const next = await work();
      // The player may have moved on to another scene; `show` still belongs to this one.
      if (next) { Object.assign(draft, { sheet: film.sheet, art: film.art }); scene.show(next); }
    } catch (e) { if (live.current) setMessage(reason(e)); }
    finally { if (live.current) setBusy(""); }
  };
  const remake = (redraw: boolean) => async () => {
    if (typed && !confirm("Your typed changes to this scene will be replaced. Continue?")) return;
    return remakeFilm({ film, provider: scene.provider, source: scene.source, tools: filmTools, redraw });
  };
  return <div className="flex flex-col gap-4">
    <h3 className="font-semibold">{scene.name}</h3>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} disabled={!typed || !!busy} onClick={run("Applying", async () => {
        const next = { ...film, sheet, art, tex: await filmTex(sheet) };
        await filmTools.inspect(next); // throws when it cannot be drawn, before the player gets it
        return next;
      })}>Apply</button>
      <button type="button" className={button} disabled={!!busy || !film.plan} onClick={run("Animating again", remake(false))}>Animate again</button>
      <button type="button" className={button} disabled={!!busy || !film.plan} onClick={run("Drawing and animating again", remake(true))}>Redraw and animate</button>
      <button type="button" className={button} disabled={!!busy || !scene.edited} onClick={() => scene.show(undefined)}>Undo changes</button>
      <button type="button" className={button} disabled={!!busy || typed || !scene.edited} onClick={run("Saving", async () => { await scene.save(film); setMessage("Saved to this video."); })}>Save to video</button>
    </div>
    <p role="status" className="text-xs text-subtle">{busy ? `${busy}…` : message || (typed ? "Apply to see your changes." : scene.edited ? "Changed, not saved yet." : film.plan ? "As it was made." : "Made before storyboards were saved: you can edit it, but not make it again.")}</p>
    {notes && <details open={notes.length > 0 && notes.length < 6}><summary className="cursor-pointer">{notes.length ? `${notes.length} problem(s) found` : "No problems found"}</summary>
      <ul className="mt-2 list-disc pl-5 text-xs text-muted">{notes.map((n, i) => <li key={i}>{n}</li>)}</ul></details>}
    <label className="flex flex-col gap-2">Animation steps<textarea rows={22} spellCheck={false} value={sheet} onChange={e => setSheet(draft.sheet = e.target.value)} className={area} /></label>
    <label className="flex flex-col gap-2">Drawings (SVG)<textarea rows={14} spellCheck={false} value={art} onChange={e => setArt(draft.art = e.target.value)} className={area} /></label>
  </div>;
}

function Calls() {
  const calls = useSyncExternalStore(subscribeCalls, allCalls);
  if (!calls.length) return <p className="text-subtle">AI calls show up here while a video is being made or you ask a question. They're kept until you close the app.</p>;
  return <div className="flex flex-col gap-2">
    <button type="button" className={`${button} self-end`} onClick={clearCalls}>Clear</button>
    {calls.map(call => <CallRow key={call.id} call={call} />)}
  </div>;
}

function CallRow({ call }: { call: Call }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(call.prompt);
  return <details className="rounded-md border border-line p-3" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer"><span className="font-medium">{call.step}</span>
      <span className="ml-2 text-xs text-subtle">{[call.opts.model, call.opts.effort, seconds(call.ms), new Date(call.at).toLocaleTimeString(), call.error && "failed"].filter(Boolean).join(" · ")}</span></summary>
    {open && <div className="mt-3 flex flex-col gap-3">
      {call.opts.system && <details><summary className="cursor-pointer text-xs text-muted">System prompt</summary><pre className="mt-2 text-xs whitespace-pre-wrap">{call.opts.system}</pre></details>}
      <label className="flex flex-col gap-2 text-xs text-muted">Prompt<textarea rows={12} spellCheck={false} value={text} onChange={e => setText(e.target.value)} className={area} /></label>
      <button type="button" className={`${button} self-start`} onClick={() => { void selectedProvider.complete(text, call.opts).catch(() => { /* shown in the new row */ }); }}>Run again</button>
      <div className="text-xs text-muted">{call.error ? "Error" : "Answer"}<pre className="mt-2 max-h-96 overflow-auto text-fg whitespace-pre-wrap">{call.error ?? call.answer ?? "Still running…"}</pre></div>
    </div>}
  </details>;
}

function Log() {
  const [text, setText] = useState("");
  const [filter, setFilter] = useState("");
  const [paused, setPaused] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (paused) return;
    let live = true;
    const read = () => devLogTail().then(t => { if (live) setText(t); }, e => { if (live) setText(reason(e)); });
    void read();
    const timer = setInterval(read, 1500);
    return () => { live = false; clearInterval(timer); };
  }, [paused]);
  const lines = text.split("\n").filter(l => l.toLowerCase().includes(filter.toLowerCase())).slice(-600).join("\n");
  useEffect(() => { if (!paused) end.current?.scrollIntoView?.({ block: "end" }); }, [lines, paused]);
  return <div className="flex flex-col gap-3">
    <div className="sticky top-0 flex gap-2 bg-surface pb-2">
      <input type="search" aria-label="Filter the log" placeholder="Filter" value={filter} onChange={e => setFilter(e.target.value)} className="ui-field flex-1" />
      <button type="button" className={button} onClick={() => setPaused(p => !p)}>{paused ? "Follow" : "Pause"}</button>
    </div>
    <pre className="text-xs whitespace-pre-wrap break-words text-muted">{lines.trim() || "Nothing logged yet."}</pre>
    <div ref={end} />
  </div>;
}
