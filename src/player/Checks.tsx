import { Cancel01Icon, MinusSignIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import ChalkCircle from "@/components/ChalkCircle";
import Icon from "@/components/Icon";
import type { Checkpoint } from "@/gen/checkpoints";

export type CheckStatus = "upcoming" | "right" | "wrong" | "skipped";
const MARKS = { right: Tick02Icon, wrong: Cancel01Icon, skipped: MinusSignIcon };
const NOTES: Partial<Record<CheckStatus, string>> = { wrong: "Not right yet", skipped: "Skipped" };

/** The Quiz tab: every question in full, with its number in a chalk circle, and one button to go through them. */
export default function Checks({ checkpoints, status, active, onOpen, isReady, onQuiz, taking, complete }: {
  checkpoints: Checkpoint[]; status: Record<string, CheckStatus>; active?: string | null;
  onOpen: (cp: Checkpoint) => void; isReady: (cp: Checkpoint) => boolean; onQuiz: () => void; taking?: boolean; complete: boolean;
}) {
  if (!checkpoints.length) return <p className="p-6 text-center text-sm text-subtle">Questions show up here once they are ready.</p>;
  const right = checkpoints.filter(c => status[c.id] === "right").length;
  const ready = checkpoints.filter(isReady).length, all = complete || ready === checkpoints.length;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ol aria-label="Quiz questions" className="min-h-0 flex-1 overflow-y-auto p-3">
        {checkpoints.map((cp, i) => {
          const s = status[cp.id] ?? "upcoming", ok = isReady(cp), now = active === cp.id, note = ok ? NOTES[s] : "Not ready yet";
          return <li key={cp.id}><button type="button" className="pl-question" disabled={!ok} aria-current={now || undefined} onClick={() => onOpen(cp)}
            aria-label={`Question ${i + 1}: ${cp.prompt} (${s})`}>
            <ChalkCircle turn={i} tone={now ? "now" : s === "right" ? "full" : "empty"}>{s === "upcoming" || now ? i + 1 : <Icon icon={MARKS[s]} size={16} />}</ChalkCircle>
            <span>{cp.prompt}{note && <small>{note}</small>}</span></button></li>;
        })}
      </ol>
      <div className="border-t border-line px-4 py-3">
        {!taking && <button type="button" disabled={!ready} onClick={onQuiz} className="tl-primary w-full">Take the quiz</button>}
        <p className={`${taking ? '' : 'mt-2 '}text-center text-[13px] text-subtle tabular-nums`}>{all ? `${right} of ${checkpoints.length} right` : `${ready} of ${checkpoints.length} ready`}</p>
      </div>
    </div>
  );
}
