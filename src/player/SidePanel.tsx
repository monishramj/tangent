import { TextArea } from '@/components/ui/TextField';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowLeft02Icon, ArrowUp02Icon, Cancel01Icon, BookOpen01Icon, BubbleChatIcon, CheckListIcon, TextAlignLeftIcon, PlayIcon, PlusSignIcon } from "@hugeicons/core-free-icons";
import Icon from "@/components/Icon";
import PillTabs from "@/components/PillTabs";
import GlassSurface from "@/components/GlassSurface";
import ShinyText from "@/components/ShinyText";
import type { Thread } from "@/storage/store";
import type { Line } from "@/tutor/narration";
import RichText from "./RichText";

export type Tab = "ask" | "transcript" | "checks" | "textbook";
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const WIDTH_KEY = "tangent.panelWidth";
const maxWidth = () => Math.max(320, Math.min(900, window.innerWidth * .7));
const clampWidth = (width: number) => Math.max(320, Math.min(maxWidth(), width));
const chip = "inline-flex min-h-8 items-center rounded-full border border-line px-3 text-xs text-subtle tabular-nums transition-colors hover:bg-fg/10 hover:text-fg";

type Props = {
  tab: Tab; onTab: (t: Tab) => void; onClose: () => void; time: number;
  lines: Line[]; threads: Thread[]; activeThread: string | null; onSelectThread: (id: string | null) => void;
  shownMarks?: number; onShowMarks?: (at: number) => void;
  onSend: (q: string, threadId: string | null) => void; thinking: boolean;
  onSeek: (t: number) => void; onResume: (t: number) => void;
  /** The Checks tab's content; the tab shows only when given. */
  checks?: ReactNode;
  checksBadge?: ReactNode;
  textbook?: ReactNode;
};

// Docked beside the video (never over it). Tinted glass, chat-style threads pinned to video moments.
export default function SidePanel(p: Props) {
  const [width, setWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(WIDTH_KEY));
      return clampWidth(saved > 0 && Number.isFinite(saved) ? saved : 400);
    } catch { return clampWidth(400); }
  });
  const wrapper = useRef<HTMLDivElement>(null);
  const frame = useRef(0);
  const drag = useRef<{ x: number; width: number; next: number } | null>(null);
  const finishDrag = () => {
    if (!drag.current) return;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    resize(drag.current.next);
    drag.current = null;
    if (wrapper.current) delete wrapper.current.dataset.resizing;
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const resize = (value: number) => {
    const next = clampWidth(value);
    wrapper.current?.style.setProperty("--panel-width", `${next}px`);
    setWidth(next);
    try { localStorage.setItem(WIDTH_KEY, String(next)); } catch { /* fine */ }
  };
  useEffect(() => {
    const onResize = () => setWidth(w => clampWidth(w));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const tabs: [Tab, string, typeof BubbleChatIcon][] = [
    ...(p.checks ? [["checks", "Checks", CheckListIcon] as [Tab, string, typeof BubbleChatIcon]] : []),
    ...(p.textbook ? [["textbook", "Textbook", BookOpen01Icon] as [Tab, string, typeof BubbleChatIcon]] : []),
    ["transcript", "Transcript", TextAlignLeftIcon], ["ask", "Ask", BubbleChatIcon],
  ];
  return (
    // Always docked beside the video (its width grows open, so the video eases smaller instead of jumping).
    // backgroundOpacity gives the frost a visible tint even with only black behind it.
    <div ref={wrapper} className="panel-open relative flex shrink-0 justify-end overflow-clip py-3 pr-3" style={{ "--panel-width": `${width}px` } as CSSProperties}>
    <div role="separator" aria-orientation="vertical" aria-label="Resize panel" tabIndex={0}
      aria-valuemin={320} aria-valuemax={maxWidth()} aria-valuenow={width}
      className="absolute inset-y-3 left-0 z-10 w-2 touch-none cursor-col-resize rounded-full hover:bg-fg/15 focus-visible:bg-fg/15"
      onPointerDown={e => {
        if (e.button !== 0) return;
        e.preventDefault();
        drag.current = { x: e.clientX, width, next: width };
        wrapper.current!.dataset.resizing = "true";
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={e => {
        if (!drag.current) return;
        drag.current.next = clampWidth(drag.current.width + drag.current.x - e.clientX);
        if (!frame.current) frame.current = requestAnimationFrame(() => {
          frame.current = 0;
          if (drag.current) wrapper.current?.style.setProperty("--panel-width", `${drag.current.next}px`);
        });
      }}
      onPointerUp={e => { if (drag.current) { finishDrag(); e.currentTarget.releasePointerCapture(e.pointerId); } }}
      onLostPointerCapture={finishDrag}
      onPointerCancel={finishDrag}
      onKeyDown={e => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault(); e.stopPropagation();
          resize(width + (e.key === "ArrowLeft" ? 24 : -24));
        }
      }} />
    <GlassSurface width="100%" height="100%" borderRadius={16} backgroundOpacity={0.18}>
    <div role="dialog" aria-label="Side panel" className="flex size-full flex-col overflow-hidden rounded-2xl">
      <header className="flex items-center gap-1 p-2">
        <PillTabs value={p.tab} onValueChange={p.onTab} items={tabs.map(([value, label, icon]) => ({
          value, label, content: <><Icon icon={icon} size={22} />{value === "checks" && p.checksBadge}</>,
        }))} />
        <button type="button" aria-label="Close panel" onClick={p.onClose} className="ml-auto grid size-10 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-fg/10 hover:text-fg"><Icon icon={Cancel01Icon} size={18} /></button>
      </header>
      {p.tab === "ask" && <Ask {...p} />}
      {p.tab === "transcript" && <Transcript {...p} />}
      {p.tab === "checks" && p.checks}
      {p.tab === "textbook" && p.textbook}
    </div>
    </GlassSurface>
    </div>
  );
}

function Ask({ shownMarks, onShowMarks, threads, activeThread, onSelectThread, onSend, thinking, time, onSeek, onResume }: Props) {
  const thread = threads.find(t => t.id === activeThread);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView?.({ block: "end" }); }, [thread?.messages.length, thinking]);
  const [draft, setDraft] = useState("");
  useEffect(() => setDraft(""), [activeThread]);
  const submit = () => { const q = draft.trim(); if (!q || thinking) return; setDraft(""); onSend(q, activeThread); };
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto px-4">
        {thread ? (
          <div className="flex flex-col gap-2 pb-3">
            <div className="flex items-center gap-1">
              <button type="button" aria-label="All questions" onClick={() => onSelectThread(null)} className="grid size-9 place-items-center rounded-full text-muted transition-colors hover:bg-fg/10"><Icon icon={ArrowLeft02Icon} size={18} /></button>
              <button type="button" className={chip} onClick={() => onSeek(thread.t)}>▶ {clock(thread.t)}</button>
            </div>
            {thread.messages.map((m, i) => (
              <div key={i} className={`fade-up flex flex-col gap-0.5 ${m.role === "user" ? "items-end" : "items-start"}`}>
                <p className={`break-words text-sm leading-6 ${m.role === "user" ? "max-w-[90%] whitespace-pre-line rounded-2xl bg-fg/10 px-3 py-2" : "w-full py-2 text-fg"}`}>
                  {m.role === "tutor" ? <RichText text={m.text} /> : m.text}</p>
                {!!m.annotations?.length && onShowMarks && <button type="button" className={chip} aria-pressed={shownMarks === m.at}
                  onClick={() => onShowMarks(shownMarks === m.at ? -1 : m.at)}>{shownMarks === m.at ? "Hide marks" : "Show on video"}</button>}
                {m.role === "tutor" && i === thread.messages.length - 1 && <button type="button" onClick={() => onResume(thread.t)} className="flex h-7 items-center gap-1 rounded-full px-2 text-xs text-subtle transition-colors hover:bg-fg/10 hover:text-fg"><Icon icon={PlayIcon} size={12} className="fill-current" />Resume</button>}
              </div>
            ))}
            {thinking && <p role="status" aria-label="Thinking" className="text-sm"><ShinyText text="Thinking…" color="rgba(255,255,255,.5)" shineColor="#fff" /></p>}
            <div ref={end} />
          </div>
        ) : threads.length ? (
          <ul aria-label="Questions" className="flex flex-col gap-2 pb-3">
            {threads.map(t => <li key={t.id}>
              <button type="button" onClick={() => onSelectThread(t.id)} className="flex w-full flex-col gap-0.5 rounded-xl border border-line px-3 py-2 text-left">
                <span className="line-clamp-2 text-fg">{t.title}</span>
                <span className="text-xs text-subtle tabular-nums">{clock(t.t)} · {Math.ceil(t.messages.length / 2)} {t.messages.length > 2 ? "replies" : "reply"}</span>
              </button>
            </li>)}
          </ul>
        ) : <p className="pt-6 text-center text-sm text-subtle">Paused at {clock(time)}. Ask about what's on screen or what was just said.<br />Your questions stay here as threads you can come back to.</p>}
      </div>
      {thread && !thinking && thread.messages.slice(-1)[0]?.role === "tutor" && !draft && <div className="flex flex-wrap gap-1 px-3 pb-3">
        {["Explain more simply", "Show me why"].map(q => <button key={q} type="button" className={chip} onClick={() => onSend(q, thread.id)}>{q}</button>)}
      </div>}
      <form className="flex items-end gap-2 border-t border-line p-3" onSubmit={e => { e.preventDefault(); submit(); }}>
        {thread && <button type="button" aria-label="New question" onClick={() => onSelectThread(null)} className="grid size-11 shrink-0 place-items-center rounded-full border border-line text-muted transition-colors hover:bg-fg/10 hover:text-fg"><Icon icon={PlusSignIcon} size={18} /></button>}
        <TextArea aria-label={thread ? "Reply in thread" : "Ask about this moment"} rows={1} value={draft} autoFocus
          onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
          placeholder={thread ? "Follow up…" : "Ask about this moment…"}
          className="max-h-32 flex-1 rounded-2xl bg-bg/60 px-4" />
        <button type="submit" aria-label="Send" disabled={thinking || !draft.trim()} className="grid size-11 shrink-0 place-items-center rounded-full bg-fg text-bg transition-transform hover:scale-105 active:scale-95 disabled:opacity-40 disabled:hover:scale-100"><Icon icon={ArrowUp02Icon} size={20} /></button>
      </form>
    </>
  );
}

function Transcript({ lines, threads, time, onSeek, onSelectThread, onTab }: Props) {
  const nowIdx = lines.reduce((k, l, i) => l.t <= time + .01 ? i : k, -1);
  const items = [...lines.map((l, i) => ({ t: l.t, line: l, i })), ...threads.map(th => ({ t: th.t + .001, thread: th }))].sort((a, b) => a.t - b.t);
  const now = useRef<HTMLButtonElement>(null);
  useEffect(() => { now.current?.scrollIntoView?.({ block: "center", behavior: "smooth" }); }, [nowIdx]);
  if (!lines.length) return <p className="p-6 text-center text-sm text-subtle">The transcript fills in as scenes arrive.</p>;
  return (
    <ol aria-label="Transcript" className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
      {items.map((x, k) => "line" in x && x.line ? (
        <li key={k}><button ref={x.i === nowIdx ? now : undefined} type="button" aria-current={x.i === nowIdx} onClick={() => onSeek(x.line!.t)}
          className={`flex min-h-10 w-full gap-3 rounded-xl border border-transparent px-3 py-2 text-left ${x.i === nowIdx ? "bg-fg/10 text-fg" : x.i < nowIdx ? "text-muted" : "text-subtle"}`}>
          <span className="w-9 shrink-0 pt-0.5 text-xs tabular-nums">{clock(x.line.t)}</span><span>{x.line.say}</span>
        </button></li>
      ) : "thread" in x && x.thread ? (
        <li key={k} className="py-1 pl-12"><button type="button" onClick={() => { onSelectThread(x.thread!.id); onTab("ask"); }} className="min-h-10 w-full rounded-2xl border border-line px-4 py-2 text-left text-sm">
          <span className="text-xs text-subtle">You asked</span><span className="block text-fg">{x.thread.title}</span>
        </button></li>
      ) : null)}
    </ol>
  );
}
