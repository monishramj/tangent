import { TextArea } from '@/components/ui/TextField';
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import Icon, { type IconName } from "@/components/Icon";
import ChalkPlaceholder from "@/components/ChalkPlaceholder";
import LoadingCircle from "@/components/LoadingCircle";
import type { Thread } from "@/storage/store";
import RichText from "./RichText";

export type Tab = "checks" | "ask" | "textbook" | "sections";
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const WIDTH_KEY = "tangent.panelWidth";
/** The video always keeps more than half of the window. */
const maxWidth = () => Math.min(900, window.innerWidth * .42);
const minWidth = () => Math.min(320, window.innerWidth / 3);
const clampWidth = (width: number) => Math.max(minWidth(), Math.min(maxWidth(), width));
const chip = "inline-flex min-h-8 items-center rounded-full border border-line px-3 text-xs text-subtle tabular-nums transition-colors hover:bg-fg/10 hover:text-fg";

type Props = {
  tab: Tab; onTab: (t: Tab) => void; onClose: () => void; time: number;
  threads: Thread[]; activeThread: string | null; onSelectThread: (id: string | null) => void;
  onSend: (q: string, threadId: string | null) => void; thinking: boolean; threadsLoading?: boolean;
  onSeek: (t: number) => void; onResume: (t: number) => void;
  /** The Quiz tab's content; the tab shows only when given. */
  checks?: ReactNode;
  /** The parts of this video; the tab shows only when given. */
  sections?: ReactNode;
  textbook?: ReactNode;
};

// Docked beside the video (never over it): the quiz, questions pinned to video moments, the textbook, the video's sections.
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
  const tabs = ([["checks", "Quiz", "quiz", p.checks], ["ask", "Chat", "chat", true], ["textbook", "Textbook", "book", p.textbook], ["sections", "Sections", "sections", p.sections]] satisfies
    [Tab, string, IconName, ReactNode][]).filter(tab => tab[3]);
  const moveTab = (e: KeyboardEvent<HTMLElement>) => {
    const i = tabs.findIndex(t => t[0] === p.tab), n = tabs.length;
    const next = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i + n - 1) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (next < 0) return;
    e.preventDefault(); e.stopPropagation();
    p.onTab(tabs[next][0]);
    (e.currentTarget.children[next] as HTMLElement).focus();
  };
  return (
    // Always docked beside the video (its width grows open, so the video eases smaller instead of jumping).
    <div ref={wrapper} className="panel-open relative flex shrink-0 overflow-clip" style={{ "--panel-width": `${width}px` } as CSSProperties}>
    <div role="separator" aria-orientation="vertical" aria-label="Resize panel" tabIndex={0}
      aria-valuemin={minWidth()} aria-valuemax={maxWidth()} aria-valuenow={width}
      className="absolute inset-y-0 left-0 z-10 w-2 touch-none cursor-col-resize rounded-full hover:bg-fg/15 focus-visible:bg-fg/15"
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
    <div role="dialog" aria-label="Side panel" className="flex size-full flex-col overflow-hidden border-l border-line bg-[var(--side-bg)]">
      <header data-tauri-drag-region className="pl-side-top">
        <div data-tauri-drag-region className="pl-pill">
          <div role="tablist" aria-label="Side panel" className="pl-tabs" onKeyDown={moveTab}>{tabs.map(([value, label, icon]) =>
            <button key={value} type="button" role="tab" aria-label={label} title={label} aria-selected={p.tab === value} tabIndex={p.tab === value ? 0 : -1} onClick={() => p.onTab(value)}>
              <Icon icon={icon} size={21} />{p.tab === value && label}</button>)}</div>
          <button type="button" aria-label="Close panel" title="Close" onClick={p.onClose} className="ml-auto grid size-10 shrink-0 place-items-center rounded-full text-fg/80 transition-colors hover:bg-surface-2 hover:text-fg"><Icon icon="close" size={20} /></button>
        </div>
      </header>
      {p.tab === "ask" && <Ask {...p} />}
      {p.tab === "sections" && p.sections}
      {p.tab === "checks" && p.checks}
      {p.tab === "textbook" && p.textbook}
    </div>
    </div>
  );
}

function Ask({ threads, activeThread, onSelectThread, onSend, thinking, threadsLoading, time, onSeek, onResume }: Props) {
  const thread = threads.find(t => t.id === activeThread);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView?.({ block: "end" }); }, [thread?.messages.length, thinking]);
  const [draft, setDraft] = useState("");
  const submit = () => { const q = draft.trim(); if (!q || thinking) return; setDraft(""); onSend(q, activeThread); };
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4">
        {thread ? (
          <div className="flex flex-col gap-2 pb-3">
            <div className="flex items-center gap-1">
              <button type="button" aria-label="All questions" onClick={() => onSelectThread(null)} className="grid size-9 place-items-center rounded-full text-muted transition-colors hover:bg-fg/10"><Icon icon="back" size={18} /></button>
              <button type="button" className={chip} onClick={() => onSeek(thread.t)}>▶ {clock(thread.t)}</button>
            </div>
            {thread.messages.map((m, i) => (
              <div key={i} className={`fade-up flex flex-col gap-0.5 ${m.role === "user" ? "items-end" : "items-start"}`}>
                <p className={`max-w-[92%] rounded-2xl px-3 py-1.5 text-[14px] leading-[1.5] ${m.role === "user" ? "whitespace-pre-line bg-fg text-bg" : "bg-surface-2 text-fg"}`}>
                  {m.role === "tutor" ? <RichText text={m.text} /> : m.text}</p>
                {m.role === "tutor" && i === thread.messages.length - 1 && <button type="button" onClick={() => onResume(thread.t)} className="flex h-7 items-center gap-1 rounded-full px-2 text-xs round mt-1 font-semibold text-fg transition-colors hover:bg-surface-2"><Icon icon="play" size={12} />Resume the video</button>}
              </div>
            ))}
            {thinking && thread.messages[thread.messages.length - 1]?.role === "user" && <p className="flex items-center gap-2 text-sm text-subtle fade-in"><LoadingCircle label="Thinking" size={18} />Thinking</p>}
            <div ref={end} />
          </div>
        ) : threads.length ? (
          <ul aria-label="Questions" className="flex flex-col gap-2 pb-3">
            {threads.map(t => <li key={t.id}>
              <button type="button" onClick={() => onSelectThread(t.id)} className="flex w-full flex-col gap-0.5 rounded-xl px-3 py-2 text-left hover:bg-surface-2">
                <span className="line-clamp-2 text-fg">{t.title}</span>
                <span className="text-xs text-subtle tabular-nums">At {clock(t.t)}, {Math.ceil(t.messages.length / 2)} {t.messages.length > 2 ? "replies" : "reply"}</span>
              </button>
            </li>)}
          </ul>
        ) : threadsLoading ? <ChalkPlaceholder label="Loading questions" shape="row" count={3} /> : <p className="fade-in pt-6 text-center text-sm text-subtle">Paused at {clock(time)}. Ask about what's on screen or what was just said.<br />Your questions stay here as threads you can come back to.</p>}
      </div>
      <form className="flex items-end gap-2 border-t border-line p-3" onSubmit={e => { e.preventDefault(); submit(); }}>
        {thread && <button type="button" aria-label="New question" onClick={() => onSelectThread(null)} className="grid size-11 shrink-0 place-items-center rounded-full border border-line text-muted transition-colors hover:bg-fg/10 hover:text-fg"><Icon icon="plus" size={18} /></button>}
        <TextArea aria-label={thread ? "Reply in thread" : "Ask about this moment"} rows={1} value={draft} autoFocus
          onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
          placeholder={thread ? "Ask a follow-up" : "Ask about this moment"}
          className="max-h-32 flex-1 rounded-2xl bg-bg/60 px-4" />
        <button type="submit" aria-label="Send" disabled={thinking || !draft.trim()} className="grid size-11 shrink-0 place-items-center rounded-full bg-fg text-bg transition-transform hover:scale-105 active:scale-95 disabled:opacity-40 disabled:hover:scale-100"><Icon icon="up" size={20} /></button>
      </form>
    </>
  );
}
