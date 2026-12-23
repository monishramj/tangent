import { useState } from 'react';
import type { VideoBundle } from '../storage/videos';
import { readWatchProgress } from '../storage/watchProgress';
import type { SectionRef } from './api';
import type { FolderTile, SourceSummary } from './LibraryView';
import VideoList, { WatchBar, type Appearances } from './VideoList';

type VideoActions = {
  videos: VideoBundle[];
  onOpen: (video: VideoBundle) => void;
  onDelete?: (id: string) => void | Promise<void>;
};
export type StudySource = SourceSummary & { sections?: SectionRef[] };
export function StudyDesk({ courses, appearances, videos, onOpen, onDelete, uploads }: VideoActions & {
  courses: FolderTile[]; appearances: Appearances; uploads?: React.ReactNode;
}) {
  const [courseId, setCourseId] = useState<string>();
  const [search, setSearch] = useState('');
  const selected = courses.some(c => c.id === courseId) ? courseId : undefined;
  const query = search.trim().toLowerCase();
  const visible = videos.filter(v => {
    const course = appearances.get(v.source.pdfPath)?.course;
    return (!selected || course?.id === selected) &&
      (!query || [v.title, course?.name].some(value => value?.toLowerCase().includes(query)));
  });
  const continuing = videos.flatMap(video => {
    const progress = readWatchProgress(video.id);
    return progress?.position && !progress.watched ? [{ video, updatedAt: progress.updatedAt }] : [];
  }).sort((a, b) => b.updatedAt - a.updatedAt).map(item => item.video);
  return <>
    {continuing.length > 0 && <section className="tl-section" aria-labelledby="tl-continue"><h2 id="tl-continue">Continue watching</h2>
      <VideoList layout="continue" videos={continuing} appearances={appearances} onOpen={onOpen} label="Continue watching" />
    </section>}
    {uploads}
    <section className="tl-section" aria-label="Video library">
      <div className="tl-study-controls">
        <div className="tl-chips" role="group" aria-label="Filter by course">
          <button className="tl-quiet" aria-pressed={!selected} onClick={() => setCourseId(undefined)}>All</button>
          {courses.map(c => <button className="tl-quiet" key={c.id} aria-pressed={selected === c.id} onClick={() => setCourseId(c.id)}>
            {c.name}{c.emoji && <span aria-hidden>{c.emoji}</span>}
          </button>)}
        </div>
        <input className="tl-video-search" type="search" aria-label="Search videos" placeholder="Search videos" value={search} onChange={e => setSearch(e.target.value)} />
      </div>
      {visible.length ? <VideoList layout="grid" videos={visible} appearances={appearances} onOpen={onOpen} onDelete={onDelete} label="All videos" />
        : <p className="tl-empty" role="status">{selected || query ? 'No matching videos.' : 'No videos yet.'}</p>}
    </section>
  </>;
}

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
    const rows = (source.sections ?? []).map(section => ({ section, video: matches?.get(section.id) }));
    const placed = new Set(rows.flatMap(row => row.video ? [row.video.id] : []));
    const extra = videos.filter(video => video.source.pdfPath === source.pdfPath && !placed.has(video.id));
    return { source, rows, extra };
  });
}

export function CourseMap({ groups, onOpen, onChoose, onDelete }: Omit<VideoActions, 'videos'> & {
  groups: ReturnType<typeof courseMap>; onChoose: (sourceId: string, sectionId?: string) => void;
}) {
  return <section className="tl-section" aria-label="Course map">
    {!groups.length && <p className="tl-empty">Add a source to start your course map.</p>}
    {groups.map(({ source, rows, extra }) => <div className="tl-map-source" key={source.id}>
      <div className="tl-section-head"><h2>{source.name}</h2>
        {!rows.length && <button className="tl-quiet" aria-label={`Choose sections for ${source.name}`} onClick={() => onChoose(source.id)}>Choose sections</button>}
      </div>
      {rows.length > 0 && <ul className="tl-map-rows" role="list" aria-label={`Sections in ${source.name}`}>{rows.map(({ section, video }) => {
        const progress = video && readWatchProgress(video.id);
        const action = !video ? 'Make' : progress?.watched ? 'Watched' : progress?.position ? 'Resume' : 'Play';
        return <li className={video ? '' : 'tl-map-unmade'} key={section.id}>
          <div style={{ paddingInlineStart: Math.min(4, Math.max(0, section.level - 1)) * 12 }}><strong>{section.title}</strong><WatchBar progress={progress} /></div>
          <button className={action === 'Resume' ? 'tl-primary' : 'tl-quiet'} aria-label={`${action} ${section.title}`}
            onClick={() => video ? onOpen(video) : onChoose(source.id, section.id)}>{action}</button>
        </li>;
      })}</ul>}
      {extra.length > 0 && <VideoList videos={extra} onOpen={onOpen} onDelete={onDelete} label={`Videos from ${source.name}`} />}
    </div>)}
  </section>;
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
