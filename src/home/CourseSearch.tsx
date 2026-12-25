import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Search01Icon } from '@hugeicons/core-free-icons';
import Icon from '@/components/Icon';
import { arrowFocus } from '@/components/ui/ContextMenu';
import type { VideoBundle } from '../storage/videos';
import { splitTitle } from './chapters';
import { searchCourse, searchQuery, type CourseGroup, type StudySource } from './course';
import { Cover, kindLabel } from './LibraryView';
import { VideoThumb } from './VideoList';
import type { Drawing } from './drawings';

const MOST = 40;
function Match({ text, query }: { text: string; query: string }) {
  const at = query ? text.toLowerCase().indexOf(query) : -1;
  return at < 0 ? text : <>{text.slice(0, at)}<mark>{text.slice(at, at + query.length)}</mark>{text.slice(at + query.length)}</>;
}

/** Finds sections, videos and files of one course, in a panel over its page. */
export default function CourseSearch({ name, sources, videos, groups, drawing, onVideo, onSection, onSource, onClose }: {
  name: string; sources: StudySource[]; videos: VideoBundle[]; groups: CourseGroup[]; drawing: Drawing;
  onVideo: (video: VideoBundle) => void; onSection: (sourceId: string, sectionId: string) => void; onSource: (id: string) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState('');
  useEffect(() => { const d = dialog.current!; if (typeof d.showModal === 'function') { if (!d.open) d.showModal(); } else d.setAttribute('open', ''); }, []);
  const query = searchQuery(text), hits = searchCourse(sources, videos, text);
  const pick = (go: () => void) => () => { onClose(); go(); };
  const row = (key: string, picture: ReactNode, title: string, note: string, go: () => void) => <li key={key}><button type="button" onClick={pick(go)}>
    <span className="tl-hit-picture">{picture}</span><span><strong><Match text={title} query={query} /></strong><small>{note}</small></span></button></li>;
  const videoRow = (v: VideoBundle, title = v.title) => row(v.id, <VideoThumb video={v} drawing={drawing} bar={false} />, title, 'Video', () => onVideo(v));
  let rows: ReactNode[] = [];
  if (!query) rows = videos.slice(0, 4).map(v => videoRow(v));
  else {
    const shown = new Set<string>();
    const sections = hits.sections.flatMap(({ section, source }) => {
      const video = groups.find(g => g.source.id === source.id)?.rows.find(r => r.section.id === section.id)?.video, [number, title] = splitTitle(section.title);
      if (!video) return [row(`${source.id}/${section.id}`, <b className="round">{number}</b>, title, 'Section, no video yet', () => onSection(source.id, section.id))];
      if (shown.has(video.id)) return [];
      shown.add(video.id);
      return [videoRow(video, section.title)];
    });
    rows = [...sections, ...hits.videos.filter(v => !shown.has(v.id)).map(v => videoRow(v)), ...hits.sources.map(s => row(s.id, <Cover source={s} />, s.name, kindLabel(s), () => onSource(s.id)))].slice(0, MOST);
  }
  return <dialog ref={dialog} className="tl-search" aria-label={`Search ${name}`} onCancel={e => { e.preventDefault(); onClose(); }} onClick={e => { if (e.target === dialog.current) onClose(); }}
    onKeyDown={e => arrowFocus(e, 'input, .tl-hits button')}>
    <label className="tl-find"><Icon icon={Search01Icon} size={18} /><input type="search" autoFocus aria-label={`Search ${name}`} placeholder={`Search ${name}`} value={text} onChange={e => setText(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter') dialog.current!.querySelector<HTMLElement>('.tl-hits button')?.click(); }} /></label>
    {rows.length > 0 ? <ul className="tl-hits" aria-label={query ? 'Results' : 'Latest videos'}>{rows}</ul>
      : <p className="tl-empty" role="status">{query ? `Nothing in ${name} matches “${text.trim()}”.` : 'Search sections, videos and files.'}</p>}
  </dialog>;
}
