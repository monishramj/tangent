import { useSyncExternalStore } from 'react';

export const videoQualities = ['Auto', '720p', '1080p', '1440p', '4K'] as const;
export type VideoQuality = typeof videoQualities[number];
export const videoWidths = { '720p': 1280, '1080p': 1920, '1440p': 2560, '4K': 3840 } as const;
export const autoVideoWidth = (cssWidth: number, pixelRatio: number) => Math.min(1424, Math.round(cssWidth * pixelRatio));

export type VideoQualityStatus = {
  requested: VideoQuality;
  applied: VideoQuality;
  width: number;
  notice?: string;
};

export type VideoQualityControl = {
  value: VideoQuality;
  options: typeof videoQualities;
  setQuality: (quality: VideoQuality) => void;
  status?: VideoQualityStatus;
};

const KEY = 'tangent.videoQuality';
const read = (): VideoQuality => {
  try {
    const saved = localStorage.getItem(KEY);
    return videoQualities.find(q => q === saved) ?? 'Auto';
  } catch { return 'Auto'; }
};
export function setVideoQuality(quality: VideoQuality) {
  localStorage.setItem(KEY, quality);
  window.dispatchEvent(new Event(KEY));
}
const subscribe = (listener: () => void) => {
  window.addEventListener(KEY, listener);
  return () => window.removeEventListener(KEY, listener);
};

export function useVideoQuality() {
  return useSyncExternalStore<VideoQuality>(subscribe, read, () => 'Auto');
}

export function videoQualityAttempts(quality: VideoQuality, automaticWidth: number) {
  if (quality === 'Auto') return [{ quality, width: automaticWidth }];
  return videoQualities.slice(1, videoQualities.indexOf(quality) + 1).reverse().map<{ quality: VideoQuality; width: number }>(q => ({
    quality: q, width: videoWidths[q as keyof typeof videoWidths],
  })).concat({ quality: 'Auto', width: Math.min(960, automaticWidth) });
}
