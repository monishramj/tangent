import { TextArea } from '@/components/ui/TextField';
import { useState, type ReactNode } from "react";
import { Cancel01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { convertFileSrc } from "@tauri-apps/api/core";
import Icon from "@/components/Icon";
import ShinyText from "@/components/ShinyText";
import type { LLMProvider } from "@/llm/provider";
import { gradeAnswer, type Checkpoint, type Grade } from "@/gen/checkpoints";
import { update, type JsonStore } from "@/storage/store";

export type CheckpointResult = { response: string; correct: boolean; at: number; skipped?: boolean };
export const results = (s: JsonStore) => ({
  get: async (videoId: string) => (await s.read<Record<string, CheckpointResult>>(`checks-${videoId}`)) ?? {},
  put: (videoId: string, id: string, r: CheckpointResult) => update<Record<string, CheckpointResult>>(s, `checks-${videoId}`, all => ({ ...all, [id]: r })),
});

/** Optional context a checkpoint can carry (src/gen/checkpoints.ts). Read through this type so the card works either way. */
type CpTable = { headers: string[]; rows: string[][] };
type WithContext = Checkpoint & { table?: CpTable; figure?: string };
const tableOf = (cp: Checkpoint) => { const t = (cp as WithContext).table; return t && Array.isArray(t.headers) && Array.isArray(t.rows) ? t : undefined; };
const figureOf = (cp: Checkpoint) => { const f = (cp as WithContext).figure; return typeof f === "string" && f ? f : undefined; };
// Absolute filesystem paths go through the asset protocol; URLs (asset:, http:, data:) pass through.
const fileSrc = (p: string) => p.startsWith("/") && typeof window !== "undefined" && "__TAURI_INTERNALS__" in window ? convertFileSrc(p) : p;

const LETTERS = "ABCDE";

/** The table or figure a question is about. */
function CheckContext({ checkpoint: cp }: { checkpoint: Checkpoint }) {
  const table = tableOf(cp), figure = figureOf(cp);
  if (table) return <div data-testid="check-context" className="pl-context"><table>
    <thead><tr>{table.headers.map((h, i) => <th key={i} scope="col">{h}</th>)}</tr></thead>
    <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
  </table></div>;
  return figure ? <div data-testid="check-context" className="pl-context"><img src={fileSrc(figure)} alt="Figure for this question" draggable={false} /></div> : null;
}

export type Answering = { answer: string; grading: boolean; grade: Grade | null };
export const blank: Answering = { answer: "", grading: false, grade: null };

/** Grade a response once; reports the result. State lives with the caller so a remount shows the same thing. */
export async function runGrade(cp: Checkpoint, response: string, provider: LLMProvider, set: (a: Answering) => void, onResult: (r: CheckpointResult) => void) {
  set({ answer: response, grading: true, grade: null });
  const g = await gradeAnswer(cp, response, provider);
  set({ answer: response, grading: false, grade: g });
  onResult({ response, correct: g.correct, at: Date.now() });
}

/** Fills the picture: the video stays faintly behind it, and the player's own top bar stays above it. */
export function QuizCover({ label, children, line, onClose }: { label: string; children: ReactNode; line?: ReactNode; onClose?: () => void }) {
  return <section aria-label={label} className="pl-cover fade-in"><div className="pl-cover-in">
    {(line || onClose) && <div className="pl-cover-line"><span>{line}</span>
      {onClose && <button type="button" className="tl-text-button" onClick={onClose}><Icon icon={Cancel01Icon} size={16} />Close quiz</button>}</div>}
    {children}
  </div></section>;
}

export const sourceLabel = (cp: Checkpoint) => cp.source === "textbook" ? `from the textbook${cp.cite ? `, ${cp.cite}` : ""}` : "";

/** The question, big answers or a box to write in, and what was right about it. Controlled. */
export function Question({ checkpoint: cp, state, onAnswer, onSubmit, children }: {
  checkpoint: Checkpoint; state: Answering; onAnswer: (s: string) => void; onSubmit: (response: string) => void;
  /** What comes next: Skip before the answer, Continue after it. */
  children: ReactNode;
}) {
  const { answer, grading, grade } = state;
  const wide = cp.choices?.some(c => c.length > 60) || (cp.choices?.length ?? 0) > 4;
  return <>
    <h2>{cp.prompt}</h2>
    <CheckContext checkpoint={cp} />
    {cp.kind === "mcq"
      ? <div role="radiogroup" aria-label="Choices" className="pl-choices" data-wide={wide || undefined}>{cp.choices!.map((c, i) => {
        const right = !!grade && c === cp.answer, wrong = !!grade && c === answer && !right;
        return <button key={c} type="button" role="radio" aria-checked={answer === c} disabled={!!grade || grading} onClick={() => onSubmit(c)}
          data-s={right ? "right" : wrong ? "wrong" : grade ? "off" : undefined}>
          <i aria-hidden>{right ? <Icon icon={Tick02Icon} size={16} /> : wrong ? <Icon icon={Cancel01Icon} size={16} /> : LETTERS[i]}</i>
          <span>{c}{wrong && <small>Your answer</small>}</span></button>;
      })}</div>
      : <form className="pl-typed" onSubmit={e => { e.preventDefault(); onSubmit(answer); }}>
        <TextArea aria-label="Your answer" value={answer} disabled={!!grade || grading} onChange={e => onAnswer(e.target.value)} rows={3}
          onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); onSubmit(answer); } }} placeholder="Answer in a sentence" />
        {!grade && <button type="submit" disabled={!answer.trim() || grading} className="tl-primary">Check</button>}
      </form>}
    {grading && <p role="status"><ShinyText text="Checking…" color="rgba(255,255,255,.5)" shineColor="#fff" /></p>}
    {grade && <div aria-live="polite" className="pl-feedback fade-in"><strong>{grade.correct ? "Right" : "Not quite"}</strong><p>{grade.feedback}</p>
      {cp.kind === "short" && !grade.correct && <p className="text-subtle">A good answer: {cp.answer}</p>}</div>}
    <div className="pl-actions">{children}</div>
  </>;
}

/** One question while the video is paused. */
export default function CheckpointCard({ checkpoint: cp, index, total, provider, onResult, onContinue, onAskAbout, onWatchAgain }: {
  checkpoint: Checkpoint; index: number; total: number; provider: LLMProvider;
  onResult: (r: CheckpointResult) => void; onContinue: () => void; onAskAbout: (q: string) => void; onWatchAgain: () => void;
}) {
  const [state, setState] = useState<Answering>(blank);
  const submit = (response: string) => {
    if (!response.trim() || state.grading || state.grade) return;
    void runGrade(cp, response, provider, setState, onResult);
  };
  const skip = () => { onResult({ response: "", correct: false, at: Date.now(), skipped: true }); onContinue(); };
  return <QuizCover label="Checkpoint" line={<>Question {index + 1} of {total}{sourceLabel(cp) && `, ${sourceLabel(cp)}`}</>}>
    <Question checkpoint={cp} state={state} onAnswer={a => setState(s => ({ ...s, answer: a }))} onSubmit={submit}>
      {state.grade ? <>
        <button type="button" autoFocus onClick={onContinue} className="tl-primary">Continue</button>
        {!state.grade.correct && <><button type="button" onClick={onWatchAgain} className="tl-quiet">Watch that part again</button>
          <button type="button" className="tl-text-button" onClick={() => onAskAbout(`I got this checkpoint wrong: "${cp.prompt}" I answered "${state.answer}". Why is the answer "${cp.answer}"?`)}>Ask about it</button></>}
      </> : <button type="button" onClick={skip} disabled={state.grading} className="tl-text-button">Skip</button>}
    </Question>
  </QuizCover>;
}
