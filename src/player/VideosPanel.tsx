import { useState } from "react";
import { plainError } from "@/plainError";
import { durationLabel, VideoThumb } from "@/home/VideoList";
import { courseDrawing } from "@/home/drawings";
import { readWatchProgress, watchFraction } from "@/storage/watchProgress";
import type { VideoBundle } from "@/storage/videos";

/** The sections of this course that are videos, in book order. Nothing starts by itself. */
export default function VideosPanel({ course, videos, current, making = false, onOpen }: {
  course: string; videos: VideoBundle[]; current?: string; making?: boolean; onOpen: (video: VideoBundle) => Promise<void>;
}) {
  const [leaving, setLeaving] = useState<VideoBundle | null>(null);
  const [error, setError] = useState("");
  const open = async (v: VideoBundle) => { setError(""); try { await onOpen(v); } catch (e) { setError(`Couldn't open the saved video. ${plainError(e)}`); } };
  if (!videos.length) return <p className="p-6 text-center text-sm text-subtle">Videos you make in this course are listed here.</p>;
  return <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-3 pb-4">
    <p className="px-2 pb-2 text-[13px] text-subtle">{course}, {videos.length} {videos.length === 1 ? "video" : "videos"}</p>
    {leaving && <div role="alertdialog" aria-label="Stop making this video?" className="tl-confirm mb-2"><span>Opening “{leaving.title}” stops the video being made. The finished part is kept.</span>
      <button className="tl-primary" autoFocus onClick={() => void open(leaving)}>Open it</button><button className="tl-text-button" onClick={() => setLeaving(null)}>Stay</button></div>}
    {error && <p role="alert" className="tl-error">{error}</p>}
    <ol aria-label="Videos in this course">{videos.map(v => {
      const now = v.id === current, progress = readWatchProgress(v.id);
      const state = now ? "playing" : progress?.watched ? "watched" : watchFraction(progress) > 0 ? "started" : "";
      return <li key={v.id}><button className="tl-lesson" aria-current={now || undefined} onClick={() => { if (now) return; if (making) setLeaving(v); else void open(v); }}>
        <span aria-hidden className="shrink-0"><VideoThumb video={v} drawing={courseDrawing(course)} /></span><span><b>{v.title}</b><small>{durationLabel(v)}{state && `, ${state}`}</small></span></button></li>;
    })}</ol>
  </div>;
}
