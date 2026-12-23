export type WatchProgress = { position: number; duration: number; watched: boolean; updatedAt: number };

export const WATCHED_FRACTION = .95;

const key = (id: string) => `tangent.watch.${id}`;

export function readWatchProgress(id: string): WatchProgress | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(key(id)) ?? 'null');
    if (value && Number.isFinite(value.position) && value.position >= 0 && Number.isFinite(value.duration) && value.duration > 0 &&
      typeof value.watched === 'boolean' && Number.isFinite(value.updatedAt)) return value;
  } catch { /* Playback still works without local storage. */ }
}

export function saveWatchProgress(id: string, position: number, duration: number, complete: boolean): WatchProgress {
  const previous = readWatchProgress(id);
  const value = {
    position: Math.max(0, Math.min(position, duration)),
    duration,
    watched: !!previous?.watched || (complete && position >= duration * WATCHED_FRACTION),
    updatedAt: Date.now(),
  };
  try { localStorage.setItem(key(id), JSON.stringify(value)); } catch { /* Playback still works without local storage. */ }
  return value;
}

export function watchFraction(progress?: WatchProgress) {
  return progress?.watched ? 1 : progress ? Math.min(.99, progress.position / progress.duration) : 0;
}
