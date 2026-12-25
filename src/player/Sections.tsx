import { useEffect, useState } from "react";
import Icon from "@/components/Icon";
import ChalkPlaceholder from "@/components/ChalkPlaceholder";
import ChalkCircle from "@/components/ChalkCircle";
import { filmPicture } from "@/media/thumbs";
import type { SceneEvent } from "@/pipeline/streamVideo";
import { isSkip } from "./skipCard";

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
/** Its own title; scenes made before titles go by the first thing they say. */
export const sceneTitle = (s: SceneEvent) => s.film?.title || s.scene.beats.flatMap(b => "say" in b ? [b.say] : [])[0] || "Section";

/** Pictures come from playback; the ones a list still misses are drawn while `on`, never beside a playing video. */
export function useScenePictures(scenes: SceneEvent[], pictures: Record<number, string>, on: boolean, onPicture: (index: number, url: string) => void) {
  const [failed, setFailed] = useState<number[]>([]);
  const next = on ? scenes.findIndex((s, i) => s.film && !pictures[i] && !failed.includes(i)) : -1;
  useEffect(() => {
    if (next < 0) return;
    let live = true;
    const { film, timeline } = scenes[next];
    const timer = setTimeout(() => void filmPicture(film!, timeline.totalSec, 320)
      .then(url => { if (live) onPicture(next, url); }, () => { if (live) setFailed(f => [...f, next]); }), 120);
    return () => { live = false; clearTimeout(timer); };
  }, [next, scenes, onPicture]);
  return failed;
}

/** The parts of this video. */
export default function Sections({ scenes, offsets, current, pictures, loadingPictures, failedPictures, onOpen, making }: {
  scenes: SceneEvent[]; offsets: number[]; current: number; pictures: Record<number, string>; loadingPictures: boolean; failedPictures: number[]; onOpen: (index: number) => void; making?: string;
}) {
  let n = 0;
  return <div className="min-h-0 flex-1 overflow-y-auto px-2 pt-2 pb-4">
    <ol aria-label="Sections of this video">{scenes.map((s, i) => !isSkip(s) && ++n && <li key={s.sceneId}>
      <button type="button" className="tl-lesson" aria-current={i === current || undefined} onClick={() => onOpen(i)}>
        <span aria-hidden className="tl-number">{i === current ? <ChalkCircle turn={i} tone="now" size={30}>{n}</ChalkCircle> : n}</span>
        <span aria-hidden className="tl-thumb">{pictures[i] ? <img className="fade-in" src={pictures[i]} alt="" draggable={false} /> : s.film && loadingPictures && !failedPictures.includes(i)
          ? <ChalkPlaceholder shape="frame" className="chalk-placeholder-cover" /> : <Icon icon="play" size={18} />}</span>
        <span><b>{sceneTitle(s)}</b><small>{clock(offsets[i] ?? 0)}</small></span></button></li>)}</ol>
    {making && <p className="px-2 pt-2 text-[13px] text-subtle">{making}</p>}
  </div>;
}
