import { ArrowReloadHorizontalIcon, PlayIcon } from "@hugeicons/core-free-icons";
import Icon from "@/components/Icon";
import type { EndedPlayback, VideoPart } from "./endedPlayback";

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export const PartThumb = ({ part }: { part: VideoPart }) => <span aria-hidden className="tl-thumb">
  {part.thumbnail ? <img src={part.thumbnail} alt="" draggable={false} /> : <span className="round text-lg font-semibold">{part.index + 1}</span>}</span>;

/** The parts whose questions went wrong, each with a way back to it. */
export function WorthAnotherLook({ parts }: { parts: VideoPart[] }) {
  return parts.length ? <section aria-label="Worth another look"><h3 className="text-[15px] text-muted">Worth another look</h3>
    <ul className="pl-again">{parts.map(p => <li key={p.index}><button type="button" aria-label={`Watch ${p.title} again`} onClick={p.rewatch}>
      <PartThumb part={p} /><span><b>{p.title}</b><small>Watch from {clock(p.time)}</small></span></button></li>)}</ul></section> : null;
}

/** After the last second: every part of the video at a glance, and what to do next. */
export default function EndScreen({ title, state: { scenes, quiz, next, replay, backToCourse } }: { title: string; state: EndedPlayback }) {
  const left = quiz ? quiz.total - quiz.answered : 0;
  return <section aria-label="Video finished" className="pl-cover fade-in"><div className="pl-cover-in">
    <h2>{title} is done</h2>
    {quiz && quiz.answered > 0 && <p className="text-subtle">{quiz.right} of {quiz.total} quiz questions right</p>}
    <ol className="pl-parts" aria-label="Parts of this video">{scenes.map(p => <li key={p.index}><button type="button" onClick={p.rewatch}>
      <PartThumb part={p} /><b>{p.title}</b>{quiz?.missed.includes(p.index) && <small>Missed a question</small>}</button></li>)}</ol>
    <div className="pl-actions">
      {next && <button type="button" autoFocus className="tl-primary" onClick={() => void next.open()}>{next.kind === "video" && <Icon icon={PlayIcon} size={17} className="fill-current" />}<span className="truncate">Next: {next.title}</span></button>}
      {!next && backToCourse && <button type="button" autoFocus className="tl-primary" onClick={backToCourse}>Back to the course</button>}
      <button type="button" className="tl-quiet" onClick={replay}><Icon icon={ArrowReloadHorizontalIcon} size={18} />Replay</button>
      {quiz && (left > 0 || quiz.missed.length > 0) && <button type="button" className="tl-quiet" onClick={quiz.take}>{left > 0 ? "Take the quiz" : "Take the quiz again"}</button>}
      {next && backToCourse && <button type="button" className="tl-text-button" onClick={backToCourse}>Back to the course</button>}
    </div>
  </div></section>;
}
