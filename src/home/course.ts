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

/** Find the next lesson target after the last section covered by the current video. */
export function nextCourseItem(current: Pick<VideoBundle, 'id' | 'source'>, groups: CourseGroup[], videos: VideoBundle[]) {
  const parts = [current.source, ...(current.source.also ?? [])];
  const rows = groups.flatMap(g => g.rows.map(row => ({ ...row, source: g.source })));
  const indices = rows.flatMap(({ source, section }, i) => parts.some(p => p.pdfPath === source.pdfPath &&
    p.sectionId.split('+').some(id => section.id === id || section.merged?.includes(id))) ? [i] : []);
  const last = indices[indices.length - 1];
  if (last !== undefined) {
    const row = rows.slice(last + 1).find(r => r.video?.id !== current.id);
    if (row) return row.video ? { kind: 'video' as const, video: row.video, title: row.video.title }
      : { kind: 'section' as const, source: row.source, section: row.section, title: row.section.title };
  }
  const ordered = coursePlaylist(videos, groups);
  const at = ordered.findIndex(v => v.id === current.id);
  const next = at >= 0 ? ordered[at + 1] : undefined;
  return next && { kind: 'video' as const, video: next, title: next.title };
}
