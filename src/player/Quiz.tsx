import { useEffect, useState } from "react";
import type { LLMProvider } from "@/llm/provider";
import type { Checkpoint } from "@/gen/checkpoints";
import { blank, Question, QuizCover, runGrade, sourceLabel, type Answering, type CheckpointResult } from "./CheckpointCard";
import { WorthAnotherLook } from "./EndScreen";
import type { VideoPart } from "./endedPlayback";

/** Every question that is ready, one after another over the picture, then the score and what to watch again. */
export default function Quiz({ checkpoints, provider, parts, onAt, onResult, onClose }: {
  checkpoints: Checkpoint[]; provider: LLMProvider; parts: VideoPart[];
  /** The question on screen, for the list beside it. */
  onAt: (id?: string) => void; onResult: (id: string, r: CheckpointResult) => void; onClose: () => void;
}) {
  const [round, setRound] = useState(checkpoints);
  const [step, setStep] = useState(0);
  const [states, setStates] = useState<Record<string, Answering>>({});
  const cp = round[step] as Checkpoint | undefined, st = (cp && states[cp.id]) || blank;
  useEffect(() => { onAt(cp?.id); }, [cp?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (id: string) => (a: Answering) => setStates(p => ({ ...p, [id]: a }));
  if (cp) {
    const next = () => setStep(step + 1);
    return <QuizCover label="Quiz" onClose={onClose} line={<>Question {step + 1} of {round.length}{sourceLabel(cp) && `, ${sourceLabel(cp)}`}</>}>
      <Question key={cp.id} checkpoint={cp} state={st} onAnswer={answer => set(cp.id)({ ...st, answer })} onSubmit={response => {
        if (response.trim() && !st.grading && !st.grade) void runGrade(cp, response, provider, set(cp.id), r => onResult(cp.id, r));
      }}>
        {st.grade ? <button type="button" autoFocus onClick={next} className="tl-primary">{step === round.length - 1 ? "See your score" : "Next question"}</button>
          : <button type="button" disabled={st.grading} className="tl-text-button" onClick={() => { onResult(cp.id, { response: "", correct: false, at: Date.now(), skipped: true }); next(); }}>Skip</button>}
      </Question>
    </QuizCover>;
  }
  const missed = round.filter(c => !states[c.id]?.grade?.correct), right = round.length - missed.length;
  const again = () => { setStates({}); setRound(missed); setStep(0); };
  return <QuizCover label="Quiz" line="Your score">
    <p className="pl-score round" aria-label={`${right} of ${round.length} right`}><b>{right}</b> of {round.length} right</p>
    <WorthAnotherLook parts={parts.filter(p => missed.some(c => c.afterScene === p.index))} />
    <div className="pl-actions">
      <button type="button" autoFocus onClick={onClose} className="tl-primary">Back to the video</button>
      {missed.length > 0 && <button type="button" onClick={again} className="tl-quiet">{missed.length === 1 ? "Try that one again" : `Try those ${missed.length} again`}</button>}
    </div>
  </QuizCover>;
}
