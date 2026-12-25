import ChalkPlaceholder from '@/components/ChalkPlaceholder';
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Icon from '@/components/Icon';
import { useContextMenu } from '@/components/ui/ContextMenu';
import { DETAIL_LEVELS, estimateMinutesFor, type DetailLevel } from '../gen/script';
import { plainError } from '../plainError';
import { readWatchProgress, watchFraction } from '../storage/watchProgress';
import { sourceOf } from '../pipeline/jobs';
import type { VideoBundle } from '../storage/videos';
import { courseMap, type CourseGroup } from './course';
import { CourseDrawing, Stickman, type Drawing } from './drawings';
import PickDock from './PickDock';
import { buildTrail, countStops, currentStop, openAtFirst, picksOf, type Chapter, type Stop } from './chapters';
import { clock, partStarts } from './parts';
import { layTrail } from './trailLine';
import { jobLabel, JobsShown, VideoCard, VideoThumb, type VideoActions } from './VideoList';

export type MakeVideo = {
  detail: DetailLevel; onDetailChange: (d: DetailLevel) => void;
  /** Markdown of one section plus descendants, for the length estimate. */
  sectionMarkdown: (sourceId: string, id: string) => string;
  onGenerate: (picks: { sourceId: string; sectionIds: string[] }[], detail: DetailLevel) => void | Promise<void>;
};
const chapterDomId = (index: number) => `tl-chapter-${index}`;

function status(stops: Stop[]) {
  const { made, watched, all } = countStops(stops);
  return !made ? `${all} ${all === 1 ? 'section' : 'sections'}` : `${made} of ${all} made${made === watched ? ', all watched' : ''}`;
}

/** Past this many chapters across several files, the strip shows files with one bar per chapter. */
const STRIP_CHAPTERS = 14;
/** "STAT 350 - Chapter 7.pdf" in the course STAT 350 → "Chapter 7". */
export function fileLabel(name: string, course: string) {
  const plain = name.replace(/\.\w+$/, '');
  const rest = course && plain.toLowerCase().startsWith(course.toLowerCase()) ? plain.slice(course.length).replace(/^[\s\-–—_:]+/, '') : '';
  return rest || plain;
}
function FileStrip({ chapters, course, here, picked, onGo }: { chapters: Chapter[]; course: string; here?: Stop; picked: Set<string>; onGo: (index: number) => void }) {
  const files = new Map<string, { name: string; first: number; chapters: Chapter[] }>();
  chapters.forEach((c, i) => { const f = files.get(c.source.id); if (f) f.chapters.push(c); else files.set(c.source.id, { name: c.source.name, first: i, chapters: [c] }); });
  const bar = (c: Chapter) => {
    if (c.stops.some(s => picked.has(s.key))) return { 'data-s': 'picked' };
    const { made, watched, all } = countStops(c.stops);
    return { 'data-s': !made ? undefined : watched === all ? 'watched' : made === all ? 'made' : 'part',
      style: made && made < all ? { '--f': `${Math.round(made / all * 100)}%` } as React.CSSProperties : undefined };
  };
  return <nav className="tl-strip" aria-label="Chapters" data-many data-dense={chapters.length > 60 || undefined}>{[...files].map(([id, f]) => {
    const label = fileLabel(f.name, course);
    return <button key={id} style={{ flexGrow: Math.max(3, f.chapters.length) }} aria-current={here && f.chapters.some(c => c.stops.includes(here)) ? 'location' : undefined}
      title={f.name} aria-label={`${label}, ${status(f.chapters.flatMap(c => c.stops))}`} onClick={() => onGo(f.first)}>
      <span className="tl-strip-bars" aria-hidden>{f.chapters.map(c => <i key={c.key} {...bar(c)} />)}</span>
      <span className="tl-strip-name" aria-hidden>{label}</span></button>;
  })}</nav>;
}

/** Small bars per chapter, one per section. A chapter's bars jump to it. */
function ChapterStrip({ chapters, here, picked, onGo }: { chapters: Chapter[]; here?: Stop; picked: Set<string>; onGo: (index: number) => void }) {
  const many = chapters.length > 6, total = chapters.reduce((n, c) => n + c.stops.length, 0);
  const bar = (s: Stop) => {
    if (picked.has(s.key)) return { 'data-s': 'picked' };
    const progress = s.video && readWatchProgress(s.video.id);
    return { 'data-s': !s.video ? undefined : progress?.watched ? 'watched' : progress?.position ? 'started' : 'made',
      style: progress?.position && !progress.watched ? { '--f': `${Math.round(watchFraction(progress) * 100)}%` } as React.CSSProperties : undefined };
  };
  return <nav className="tl-strip" aria-label="Chapters" data-many={many || undefined} data-dense={total > 110 || undefined}>{chapters.map((c, i) => <button key={c.key} style={{ flexGrow: c.stops.length }}
    aria-current={here && c.stops.includes(here) ? 'location' : undefined} title={[c.number, c.title].filter(Boolean).join(' ')} aria-label={`${[c.number, c.title].filter(Boolean).join(' ')}, ${status(c.stops)}`} onClick={() => onGo(i)}>
    <span className="tl-strip-bars" aria-hidden>{c.stops.map(s => <i key={s.key} {...bar(s)} />)}</span>
    <span className="tl-strip-name" aria-hidden>{many ? c.number || i + 1 : c.title}</span></button>)}</nav>;
}

/** A section whose video already has its card at an earlier section: a smaller picture that opens the video at this part. */
function PartStop({ title, video, part, drawing, onOpen }: { title: string; video: VideoBundle; part?: { n: number; of: number; start?: number }; drawing?: Drawing; onOpen: VideoActions['onOpen'] }) {
  return <button className="tl-stop tl-part" title={`Play “${video.title}”${part?.start ? ` from ${clock(part.start)}` : ''}`} onClick={() => onOpen(video, part?.start)}>
    <i><VideoThumb video={video} drawing={drawing} bar={false} /><Icon icon="play" size={20} /></i><b>{title}</b>
    <span>{part ? `Part ${part.n} of ${part.of}${part.start ? `, from ${clock(part.start)}` : ''}` : `In “${video.title}”`}</span></button>;
}

export default function Trail({ course = '', groups, loading, make, passageIds, drawing, onChoose, onOpenSource, ...actions }: VideoActions & {
  course?: string; loading?: boolean; groups: CourseGroup[]; drawing?: Drawing; make?: MakeVideo; passageIds?: (sourceId: string, sectionIds: string[]) => string[]; onChoose: (sourceId: string, sectionId?: string) => void; onOpenSource: (sourceId: string) => void;
}) {
  const chapters = useMemo(() => buildTrail(groups), [groups]);
  const here = currentStop(chapters);
  // Sections of a video that is being made but has nothing to play yet: placed like a saved video would be.
  const jobs = useContext(JobsShown);
  const making = useMemo(() => {
    const unmade = jobs.map(j => ({ job: j, id: j.id, title: j.title, createdAt: j.createdAt, complete: false, scenes: [], source: sourceOf(j) }));
    return new Map(buildTrail(courseMap(groups.map(g => g.source), unmade)).filter(c => !c.extra).flatMap(c => c.stops.flatMap(s => s.video ? [[s.key, unmade.find(v => v.id === s.video!.id)!] as const] : [])));
  }, [groups, jobs]);
  // A video over several sections: which part each one is, and where that part starts. Worked out from that video alone,
  // so its parts keep their numbers when one of them also has a video of its own.
  const partOf = useMemo(() => {
    const shown = new Map(chapters.filter(c => !c.extra).flatMap(c => c.stops.flatMap(s => s.video ? [[s.video.id, s.video] as const] : [])));
    return new Map([...shown.values()].filter(v => v.source.also?.length || v.source.sectionId.includes('+')).flatMap(video => {
      const stops = buildTrail(courseMap(groups.map(g => g.source), [video])).filter(c => !c.extra).flatMap(c => c.stops.filter(s => s.video));
      if (stops.length < 2) return [];
      const starts = partStarts(video.scenes, stops.map(s => new Set((passageIds?.(s.sourceId, s.ids) ?? []).map(id => (video.source.also?.length ? `${s.sourceId}/` : '') + id))));
      return stops.map((s, i) => [`${video.id} ${s.key}`, { n: i + 1, of: stops.length, start: starts[i] }] as const);
    }));
  }, [chapters]); // eslint-disable-line react-hooks/exhaustive-deps
  // Until a chapter is folded by hand, the open ones follow the work (sections often arrive after the page does).
  const [opened, setOpened] = useState<Set<string> | null>(null);
  const open = opened ?? openAtFirst(chapters, here);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const { show, menu } = useContextMenu();
  const trail = useRef<HTMLDivElement>(null);
  const shape = `${chapters.map(c => `${c.key}${open.has(c.key)}${c.stops.map(s => s.video?.id ?? '').join()}`).join()}|${here?.key}|${picked.size > 0}|${[...making.keys()].join()}`;

  const lay = useCallback(() => { if (trail.current) layTrail(trail.current); }, []);
  useLayoutEffect(lay, [lay, shape]);
  useEffect(() => {
    const el = trail.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => { if (el.clientWidth && el.clientWidth !== width) { width = el.clientWidth; lay(); } });
    observer.observe(el);
    void document.fonts?.ready.then(lay);
    return () => observer.disconnect();
  }, [lay]);

  const fold = (key: string, on = !open.has(key)) => setOpened(() => { const next = new Set(open); if (on) next.add(key); else next.delete(key); return next; });
  const goTo = (i: number) => {
    fold(chapters[i].key, true);
    requestAnimationFrame(() => {
      const chapter = document.getElementById(chapterDomId(i));
      chapter?.scrollIntoView?.({ block: 'start' });
      chapter?.querySelector<HTMLElement>('.tl-fold')?.focus({ preventScroll: true });
    });
  };
  const pick = (keys: string[], on: boolean) => setPicked(current => { const next = new Set(current); keys.forEach(k => { if (on) next.add(k); else next.delete(k); }); return next; });
  const free = (c: Chapter) => c.stops.filter(s => !s.video && !making.has(s.key)).map(s => s.key);
  // A section that got its video (or left the book) is no longer picked.
  const valid = useMemo(() => new Set(chapters.flatMap(free)), [chapters, making]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = useMemo(() => new Set([...picked].filter(k => valid.has(k))), [picked, valid]);
  const picks = useMemo(() => picksOf(chapters, live), [chapters, live]);
  const parts = useMemo(() => make && live.size ? picks.flatMap(p => p.sectionIds.map(id => ({ title: groups.find(g => g.source.id === p.sourceId)?.source.sections?.find(s => s.id === id)?.title ?? id, markdown: make.sectionMarkdown(p.sourceId, id) }))) : [], [picks]); // eslint-disable-line react-hooks/exhaustive-deps
  const minutes = useMemo(() => new Map(DETAIL_LEVELS.map(d => [d, parts.length ? estimateMinutesFor(parts, d) : 0])), [parts]);
  const generate = async () => {
    if (!make || starting) return;
    setStarting(true); setError('');
    try { await make.onGenerate(picks, make.detail); setPicked(new Set()); } catch (e) { setError(`Couldn't make the video. ${plainError(e)}`); }
    finally { setStarting(false); }
  };
  const sources = new Set(chapters.map(c => c.source.id)).size;

  return <>
    {chapters.length > 0 && (sources > 1 && chapters.length > STRIP_CHAPTERS ? <FileStrip chapters={chapters} course={course} here={here} picked={live} onGo={goTo} />
      : <ChapterStrip chapters={chapters} here={here} picked={live} onGo={goTo} />)}
    {loading && <div className="tl-trail tl-trail-placeholder">
      <ChalkPlaceholder label="Loading sections" shape="row" count={4} />
    </div>}
    {error && <p className="tl-error" role="alert">{error}</p>}
    <div className="tl-trail" ref={trail} data-picking={live.size > 0 || undefined}>{chapters.map((c, i) => {
      const isOpen = open.has(c.key), { made, all } = countStops(c.stops), keys = free(c), chosen = keys.filter(k => live.has(k)).length;
      return <section key={c.key} id={chapterDomId(i)} className="tl-chapter" data-open={isOpen || undefined} aria-label={[c.number, c.title].filter(Boolean).join(' ')}>
        {sources > 1 && c.source.id !== chapters[i - 1]?.source.id && <p className="tl-trail-source"><button onClick={() => onOpenSource(c.source.id)}>{c.source.name}</button></p>}
        <header><button className="tl-fold" aria-expanded={isOpen} onClick={() => fold(c.key)}>
          <span className="tl-dot" data-s={chosen ? 'picked' : made === all ? 'full' : made ? 'part' : undefined} />
          <h2>{c.number && <span>{c.number}</span>}{c.title}</h2><span className="tl-fold-status">{status(c.stops)}</span><Icon icon="down" size={17} /></button>
          {make && keys.length > 1 && <button className="tl-all" onClick={() => { pick(keys, chosen < keys.length); if (chosen < keys.length) fold(c.key, true); }}>{chosen === keys.length ? 'Clear' : `Pick all ${keys.length}`}</button>}</header>
        {isOpen && <ul className="tl-stops">{c.stops.map(s => <li key={s.key} data-here={s === here || undefined}>
          {s.video && !s.same ? <VideoCard video={s.video} drawing={drawing} parts={partOf.get(`${s.video.id} ${s.key}`)?.of} {...actions} />
            : s.video ? <PartStop title={s.title} video={s.video} part={partOf.get(`${s.video.id} ${s.key}`)} drawing={drawing} onOpen={actions.onOpen} />
              : making.has(s.key) ? <button className="tl-stop tl-part" onClick={() => actions.onOpen(making.get(s.key)!)}><i><CourseDrawing drawing={drawing ?? 'book'} size={30} stroke={2.4} /></i><b>{s.title}</b><span>{jobLabel(making.get(s.key)!.job)}</span></button>
              : <label className="tl-stop" onContextMenu={e => show(e, `${s.title} actions`, [
                ...(make ? [{ label: live.has(s.key) ? 'Clear' : 'Pick', onSelect: () => pick([s.key], !live.has(s.key)) }] : []),
                { label: 'Open in the book', onSelect: () => onChoose(s.sourceId, s.id) }])}>
                <input type="checkbox" checked={live.has(s.key)} disabled={!make} onChange={e => pick([s.key], e.target.checked)} /><b>{s.title}</b>{s.pages > 0 && <span>{s.pages} {s.pages === 1 ? 'page' : 'pages'}</span>}</label>}
          {s === here && <>{s.video && !s.same ? <Stickman height={62} view="sit" className="tl-guy" /> : <Stickman height={50} view="stand" className="tl-guy" />}<span className="sr-only">You are here</span></>}
        </li>)}</ul>}
      </section>;
    })}</div>
    {make && <PickDock count={live.size} detail={make.detail} onDetail={make.onDetailChange} minutesFor={d => minutes.get(d) ?? 0} starting={starting} onClear={() => setPicked(new Set())} onMake={() => void generate()} />}
    {menu}
  </>;
}
