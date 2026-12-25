// What a course holds, in book order: its sections, their videos, and the lesson to go on with.
import type { VideoBundle } from '../storage/videos';
import { readWatchProgress } from '../storage/watchProgress';
import type { SectionRef } from './api';
import type { SourceSummary } from './LibraryView';

export type StudySource = SourceSummary & { sections?: SectionRef[] };
export type CourseGroup = ReturnType<typeof courseMap>[number];

export function courseMap(sources: StudySource[], videos: VideoBundle[]) {
  const byPath = new Map<string, Map<string, VideoBundle>>();
  for (const video of videos) {
    for (const source of [video.source, ...(video.source.also ?? [])]) {
      let sections = byPath.get(source.pdfPath);
      if (!sections) byPath.set(source.pdfPath, sections = new Map());
      for (const id of source.sectionId.split('+')) {
        if (!sections.has(id)) sections.set(id, video);
      }
    }
  }
  return sources.map(source => {
    const matches = byPath.get(source.pdfPath);
    const rows = (source.sections ?? []).map(section => ({ section, video: matches && [section.id, ...(section.merged ?? [])].map(id => matches.get(id)).find(Boolean) }));
    const placed = new Set(rows.flatMap(row => row.video ? [row.video.id] : []));
    const extra = videos.filter(video => video.source.pdfPath === source.pdfPath && !placed.has(video.id));
    return { source, rows, extra };
  });
}

export function coursePlaylist(videos: VideoBundle[], groups: ReturnType<typeof courseMap>) {
  const ordered = new Map<string, VideoBundle>();
  for (const group of groups) {
    for (const { video } of group.rows) if (video) ordered.set(video.id, video);
    for (const video of [...group.extra].reverse()) ordered.set(video.id, video);
  }
  for (const video of [...videos].reverse()) ordered.set(video.id, video);
  return [...ordered.values()];
}

export function resumeLesson(videos: VideoBundle[]) {
  let resume = -1, next = -1, latest = -Infinity;
  videos.forEach((video, index) => {
    const progress = readWatchProgress(video.id);
    if (progress?.watched) return;
    if (next === -1) next = index;
    if (progress?.position && progress.updatedAt > latest) {
      resume = index;
      latest = progress.updatedAt;
    }
  });
  return resume >= 0 ? resume : next;
}

export const searchQuery = (text: string) => text.trim().toLowerCase();
export const matchesSearch = (query: string, ...texts: (string | undefined)[]) =>
  texts.some(text => text?.toLowerCase().includes(query));

/** Search data is already scoped to the course, including its nested folders. */
export function searchCourse(sources: StudySource[], videos: VideoBundle[], text: string) {
  const query = searchQuery(text);
  return {
    sources: sources.filter(s => matchesSearch(query, s.name)),
    sections: sources.flatMap(source => (source.sections ?? [])
      .filter(section => matchesSearch(query, section.title))
      .map(section => ({ section, source }))),
    videos: videos.filter(v => matchesSearch(query, v.title, v.source.sectionTitle)),
  };
}
