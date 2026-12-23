import { useState } from 'react';
import { MoreHorizontalIcon, PlayIcon } from '@hugeicons/core-free-icons';
import Icon from '@/components/Icon';
import { arrowFocus } from '@/components/ui/ContextMenu';
import { plainError } from '../plainError';
import { videoDuration, type VideoBundle } from '../storage/videos';
import { readWatchProgress, watchFraction, type WatchProgress } from '../storage/watchProgress';
import type { FolderTile } from './LibraryView';

export type VideoAppearance = { course?: FolderTile; thumbnailUrl?: string };
export type Appearances = ReadonlyMap<string, VideoAppearance>;

const durationLabel = (v: VideoBundle) => {
  const seconds = Math.floor(videoDuration(v));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

function watchLabel(progress?: WatchProgress) {
  if (progress?.watched) return 'Watched';
  if (!progress?.position) return 'New';
  return `${Math.max(1, Math.ceil((progress.duration - progress.position) / 60))} min left`;
}

export function WatchBar({ progress }: { progress?: WatchProgress }) {
  const fraction = watchFraction(progress);
  return fraction > 0 ? <progress className="tl-watch-bar" value={fraction} max={1} aria-label="Watch progress" /> : null;
}

const videoMeta = (v: VideoBundle) => `${durationLabel(v)} · ${new Date(v.createdAt).toLocaleDateString()}${v.complete ? '' : ' · Partial'}`;

export default function VideoList({ videos, onOpen, onDelete, label = 'Recent videos', layout, appearances }: {
  videos: VideoBundle[]; onOpen: (video: VideoBundle) => void; onDelete?: (id: string) => void | Promise<void>; label?: string; layout?: 'grid' | 'continue' | 'playlist' | 'folder'; appearances?: Appearances;
}) {
  const [confirm, setConfirm] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const remove = async (id: string) => {
    setDeleting(true); setError('');
    try { await onDelete?.(id); setConfirm(null); } catch (e) { setError(`Couldn't delete the video. ${plainError(e)}`); }
    finally { setDeleting(false); }
  };
  if (!videos.length) return <p className="tl-empty">{label === 'Recent videos' ? 'No recent videos yet.' : 'No videos from this PDF yet.'}</p>;
  const List = layout === 'playlist' ? 'ol' : 'ul';
  const thumbnail = layout && layout !== 'folder';
  return <><List className={`tl-video-list${layout ? ` tl-study-${layout}` : ''}`} role="list" aria-label={label} onKeyDown={e => arrowFocus(e, '.tl-video-open')}>{videos.map((v, index) => {
    const appearance = appearances?.get(v.source.pdfPath);
    const progress = readWatchProgress(v.id);
    const status = watchLabel(progress);
    return <li key={v.id}>
      <div className="tl-video-row" onContextMenu={onDelete ? e => { e.preventDefault(); setConfirm(v.id); setError(''); } : undefined}>
        <button className="tl-video-open" onClick={() => onOpen(v)}>
          {layout === 'playlist' && <span className="tl-lesson-number" aria-hidden>{index + 1}</span>}
          {thumbnail ? <span className="tl-video-thumb" aria-hidden data-title={appearance?.thumbnailUrl ? undefined : v.title}>
            {appearance?.thumbnailUrl && <img src={appearance.thumbnailUrl} alt="" loading="lazy" />}
          </span> : <span className="tl-play"><Icon icon={PlayIcon} size={14} /></span>}
          <span className="tl-video-details"><strong>{v.title}</strong>
            <small>{thumbnail ? [layout !== 'playlist' && appearance?.course?.name, durationLabel(v), !v.complete && 'Partial', status].filter(Boolean).join(' · ')
              : `${videoMeta(v)}${progress ? ` · ${status === 'New' ? status : progress.watched ? status : `Resume · ${status}`}` : ''}`}</small>
            <WatchBar progress={progress} />
          </span>
        </button>
        {onDelete && <button className="tl-icon-button" aria-label={`Delete ${v.title}`} onClick={() => { setConfirm(v.id); setError(''); }}><Icon icon={MoreHorizontalIcon} size={16} /></button>}
      </div>
      {confirm === v.id && <div className="tl-confirm"><span>Delete this saved video?</span><button className="tl-text-button" disabled={deleting} onClick={() => void remove(v.id)}>Confirm delete</button><button className="tl-text-button" disabled={deleting} onClick={() => setConfirm(null)}>Keep</button></div>}
    </li>;
  })}</List>{error && <p className="tl-error" role="alert">{error}</p>}</>;
}

