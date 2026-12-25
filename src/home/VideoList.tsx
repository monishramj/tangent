import { createContext, useContext, useMemo, useState } from 'react';
import ChalkPlaceholder from "@/components/ChalkPlaceholder";
import Icon from '@/components/Icon';
import { arrowFocus, useContextMenu, type MenuItem } from '@/components/ui/ContextMenu';
import { useThumb } from '@/media/thumbs';
import { plainError } from '../plainError';
import { videoDuration, type VideoBundle } from '../storage/videos';
import { readWatchProgress, watchFraction, type WatchProgress } from '../storage/watchProgress';
import type { Job } from '../pipeline/jobs';
import { colorStyle } from '../storage/courseColors';
import { CourseDrawing, courseDrawing, type Drawing } from './drawings';

/** Where each file's videos belong: their course name and its drawing. */
export type Appearances = ReadonlyMap<string, { course?: { id: string; name: string; emoji?: string; color?: string } }>;
export type VideoActions = { /** `at`: seconds, to open it at one of its parts. */ onOpen: (video: VideoBundle, at?: number) => void; onDelete?: (id: string) => void | Promise<void>; onShowCourse?: (id: string) => void };

export const durationLabel = (v: VideoBundle) => {
  const seconds = Math.floor(videoDuration(v));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};
/** The videos being made, for every place that shows a video or its section. */
export const JobsShown = createContext<Job[]>([]);
export const jobLabel = (j: Job) => {
  const scenes = j.total ? `, ${j.made} of ${j.total} scenes` : '';
  return j.state === 'making' ? `Being made${scenes}` : j.state === 'waiting' ? 'Waiting' : `Paused${scenes}`;
};
export const minutesLeft = (p: WatchProgress) => `${Math.max(1, Math.ceil((p.duration - p.position) / 60))} min left`;
export const watchLabel = (p?: WatchProgress) => p?.watched ? 'Watched' : p?.position ? minutesLeft(p) : '';

export function WatchBar({ progress }: { progress?: WatchProgress }) {
  const fraction = progress?.watched ? 0 : watchFraction(progress);
  return fraction > 0 ? <progress className="tl-bar" value={fraction} max={1} aria-label="Watch progress" /> : null;
}

/** The video's own picture; videos without a film still show the course drawing. */
export function VideoThumb({ video, drawing = 'book', bar = true }: { video: VideoBundle; drawing?: Drawing; bar?: boolean }) {
  const url = useThumb(video.id), [waited] = useState(url === undefined); // one that is there at once does not fade in
  return <span className="tl-thumb">{url ? <img className={waited ? 'fade-in' : undefined} src={url} alt="" draggable={false} /> : url === undefined && video.scenes.some(s => s.film)
    ? <ChalkPlaceholder shape="frame" className="chalk-placeholder-cover" /> : <CourseDrawing drawing={drawing} size={54} stroke={1.8} />}
    {bar && <WatchBar progress={readWatchProgress(video.id)} />}</span>;
}

/** One box per video: picture, title, course, length, progress. `row` lays the same things side by side. */
export function VideoCard({ video, onOpen, onDelete, onShowCourse, course, drawing, number, row = false, current, parts }: VideoActions & {
  video: VideoBundle; drawing?: Drawing; course?: { id: string; name: string; emoji?: string; color?: string }; number?: number; row?: boolean; current?: boolean; /** How many of the course's sections it covers. */ parts?: number;
}) {
  const { show, menu } = useContextMenu();
  const [confirm, setConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const progress = readWatchProgress(video.id);
  const remove = async () => {
    setDeleting(true); setError('');
    try { await onDelete?.(video.id); setConfirm(false); } catch (e) { setError(`Couldn't delete the video. ${plainError(e)}`); }
    finally { setDeleting(false); }
  };
  const items = (): MenuItem[] => [
    { label: 'Play', onSelect: () => onOpen(video) },
    ...(course && onShowCourse ? [{ label: 'Show in course', onSelect: () => onShowCourse(course.id) }] : []),
    ...(onDelete ? ['separator' as const, { label: 'Delete video…', danger: true, onSelect: () => { setConfirm(true); setError(''); } }] : []),
  ];
  const job = useContext(JobsShown).find(j => j.id === video.id);
  const state = [job ? jobLabel(job) : !video.complete && 'Partial', watchLabel(progress)].filter(Boolean).join(', ');
  return <div className={`tl-card${row ? ' tl-card-row' : course ? ' tl-tint' : ''}`} style={row ? undefined : colorStyle(course?.color)} onContextMenu={e => show(e, `${video.title} actions`, items())}>
    {number !== undefined && <span className="tl-number" aria-hidden>{number}</span>}
    <VideoThumb video={video} drawing={drawing ?? courseDrawing(course?.name ?? '', course?.emoji)} />
    <span className="tl-card-text">
      <button className="tl-cover" title={video.title} aria-current={current || undefined} onClick={() => onOpen(video)}>{video.title}</button>
      <span className="tl-card-meta">{course && !row && <span>{course.name}</span>}{(!course || row) && <span>{durationLabel(video)}{parts && parts > 1 && `, ${parts} sections`}</span>}<span>{state}{state && course && !row && ', '}{course && !row && durationLabel(video)}</span></span>
      {error && <span className="tl-card-error" role="alert">{error}</span>}
    </span>
    <button className="tl-dots" aria-haspopup="menu" aria-label={`Actions for ${video.title}`} onClick={e => show(e.currentTarget, `${video.title} actions`, items())}><Icon icon="more" size={18} /></button>
    {confirm && <div className="tl-card-confirm" role="group" aria-label={`Delete ${video.title}`}><span>Delete this saved video?</span>
      <span><button className="tl-primary" autoFocus disabled={deleting} onClick={() => void remove()}>Delete video</button><button className="tl-quiet" disabled={deleting} onClick={() => setConfirm(false)}>Keep</button></span></div>}
    {menu}
  </div>;
}

const FIRST = 12;
export default function VideoList({ videos, label, layout = 'grid', appearances, drawing, ...actions }: VideoActions & {
  videos: VideoBundle[]; label: string; layout?: 'grid' | 'stack' | 'playlist'; appearances?: Appearances; drawing?: Drawing;
}) {
  const [all, setAll] = useState(false);
  const List = layout === 'playlist' ? 'ol' : 'ul';
  const shown = useMemo(() => layout !== 'grid' || all ? videos : videos.slice(0, FIRST), [videos, layout, all]);
  return <>
    <List className={`tl-videos tl-videos-${layout}`} role="list" aria-label={label} onKeyDown={e => arrowFocus(e, '.tl-cover')}>{shown.map((video, i) => <li key={video.id}>
      <VideoCard video={video} drawing={drawing} {...actions} course={appearances?.get(video.source.pdfPath)?.course} row={layout === 'playlist'} number={layout === 'playlist' ? i + 1 : undefined} /></li>)}</List>
    {shown.length < videos.length && <div className="tl-more"><button className="tl-quiet" onClick={() => setAll(true)}>Show all {videos.length} videos</button></div>}
  </>;
}
