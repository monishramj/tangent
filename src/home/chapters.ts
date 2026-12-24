import type { SectionRef } from './api';
import { topSelected } from './api';
import { treeModel } from './sectionTree';
import { resumeLesson, type CourseGroup, type StudySource } from './course';
import type { VideoBundle } from '../storage/videos';
import { readWatchProgress } from '../storage/watchProgress';
import { isOfficeSource } from '../storage/library';
import { isPhotoSource } from '../gen/transcribe';

/** One circle or card on the trail: a chapter's direct section, standing for everything under it. */
export type Stop = {
  key: string; sourceId: string; id: string; title: string; pages: number;
  /** This section and the ones inside it. */
  ids: string[];
  video?: VideoBundle;
  /** The video covers several sections and its card already stands at an earlier one. */
  same?: boolean;
};
export type Chapter = { key: string; number: string; title: string; source: StudySource; stops: Stop[]; /** Photos of the same notes: the files its stops come from. */ photos?: StudySource[]; /** Saved videos whose sections are gone. */ extra?: boolean };

/** "3.1 Limits" → ["3.1", "Limits"]; a title without a number keeps ''. */
export function splitTitle(title: string): [number: string, text: string] {
  const m = /^(?:(?:chapter|unit|part|section)\s+)?(\d{1,3}(?:\.\d{1,3})*)(?:[.:)]?\s+[-–:]?\s*)(\S.*)$/i.exec(title.trim());
  return m ? [m[1], m[2]] : ['', title.trim()];
}
const span = (sections: SectionRef[]) => {
  const at = sections.flatMap(s => s.anchors.map(a => a.page));
  return at.length ? Math.max(...at) - Math.min(...at) + 1 : 0;
};

const stem = (name: string) => name.replace(/\.\w+$/, '');
const photoSet = (name: string) => { const set = stem(name).replace(/[\s_,-]*(?:(?:page|pg|p|part)\.?\s*)?\(?\d+\)?$/i, '').trim(); return /^(?:img|dsc|photo|image|scan|screen ?shot)?$/i.test(set) ? 'Photos' : set; };

export function buildTrail(all: CourseGroup[]): Chapter[] {
  const shown = new Set<string>();
  // The same slides as PowerPoint and as PDF: the PDF has the pages to show, so it stands for both.
  const pdfs = new Set(all.flatMap(g => /\.pdf$/i.test(g.source.name) && g.rows.length ? [stem(g.source.name).toLowerCase()] : []));
  const groups = all.filter(g => !isOfficeSource(g.source.name) || !pdfs.has(stem(g.source.name).toLowerCase()) || g.extra.length > 0 || g.rows.some(r => r.video));
  return joinPhotos(groups.flatMap(({ source, rows, extra }) => {
    const sections = rows.map(r => r.section), m = treeModel(sections);
    const inside = (i: number) => rows.slice(i, m.end[i] + 1);
    const stop = (i: number): Stop => {
      let video = rows[i].video;
      for (let up = m.parent[i]; !video && up >= 0; up = m.parent[up]) video = rows[up].video;
      video ??= inside(i).find(r => r.video)?.video;
      const same = !!video && shown.has(video.id);
      if (video) shown.add(video.id);
      return { key: `${source.id}/${sections[i].id}`, sourceId: source.id, id: sections[i].id, title: splitTitle(sections[i].title)[1], pages: span(inside(i).map(r => r.section)), ids: inside(i).map(r => r.section.id), video, same };
    };
    let roots = sections.flatMap((_, i) => m.parent[i] < 0 ? [i] : []);
    // A book wrapped in one top heading: its chapters are one level down.
    while (roots.length === 1 && m.kids[roots[0]].some(k => m.kids[k].length)) roots = m.kids[roots[0]];
    const chapters: Chapter[] = [];
    const add = (i: number, number: string, title: string, stops: number[]) => chapters.push({ key: `${source.id}/${sections[i].id}`, number, title, source, stops: stops.map(stop) });
    let loose: number[] = [];
    const flush = () => {
      if (!loose.length) return;
      const one = loose.length === 1 && roots.length > 1;
      const [number, title] = one ? splitTitle(sections[loose[0]].title) : ['', source.name.replace(/\.\w+$/, '')];
      add(loose[0], number, title, loose);
      loose = [];
    };
    for (const i of roots) {
      if (!m.kids[i].length) { loose.push(i); continue; }
      flush();
      add(i, ...splitTitle(sections[i].title), m.kids[i]);
    }
    flush();
    const left = extra.filter(v => !shown.has(v.id));
    left.forEach(v => shown.add(v.id));
    if (left.length) chapters.push({ key: `${source.id}/videos`, number: '', title: `Other videos from ${source.name}`, source, extra: true,
      stops: left.map(video => ({ key: `${source.id}/${video.id}`, sourceId: source.id, id: video.id, title: video.title, pages: 0, ids: [], video })) });
    return chapters;
  }));
}

/** Photos of one set of notes, added one after the other, are one chapter with a stop per photo. */
function joinPhotos(chapters: Chapter[]): Chapter[] {
  const out: Chapter[] = [];
  for (const c of chapters) {
    if (c.extra || !isPhotoSource(c.source.name)) { out.push(c); continue; }
    const set = photoSet(c.source.name), last = out[out.length - 1];
    const stops = c.stops.map(s => isPhotoSource(s.title) ? { ...s, title: stem(s.title) } : s);
    if (last?.photos && last.title === set) { last.stops.push(...stops); last.photos.push(c.source); }
    else out.push({ ...c, number: '', title: set, stops, photos: [c.source] });
  }
  return out;
}

/** Where the student is: the video to go on with, else the first section to make after the last video. */
export function currentStop(chapters: Chapter[]): Stop | undefined {
  const stops = chapters.filter(c => !c.extra).flatMap(c => c.stops);
  const lessons = stops.filter(s => s.video && !s.same);
  const resume = resumeLesson(lessons.map(s => s.video!));
  if (resume >= 0) return lessons[resume];
  const last = stops.reduce((at, s, i) => s.video ? i : at, -1);
  return stops.slice(last + 1).find(s => !s.video) ?? stops.find(s => !s.video) ?? stops[stops.length - 1];
}
export const LONG_BOOK = 40;
/** Chapters open at first: the ones in use. In a long book only the current one, so the page stays short. */
export function openAtFirst(chapters: Chapter[], here?: Stop): Set<string> {
  const long = chapters.reduce((n, c) => n + c.stops.length, 0) > LONG_BOOK;
  return new Set(chapters.filter(c => c.stops.some(s => s === here || (!long && s.video))).map(c => c.key));
}
export const isWatched = (stop: Stop) => !!stop.video && !!readWatchProgress(stop.video.id)?.watched;
export function countStops(stops: Stop[]) {
  return { made: stops.filter(s => s.video).length, watched: stops.filter(isWatched).length, all: stops.length };
}
/** Picked stops as sections per source, in reading order. A fully picked chapter goes in as the chapter. */
export function picksOf(chapters: Chapter[], picked: Set<string>): { sourceId: string; sectionIds: string[] }[] {
  const bySource = new Map<string, { sections: SectionRef[]; ids: Set<string> }>();
  for (const { source: first, stops, extra, photos } of chapters) {
    if (extra) continue;
    for (const s of stops) if (picked.has(s.key)) {
      const source = photos?.find(p => p.id === s.sourceId) ?? first;
      let entry = bySource.get(source.id);
      if (!entry) bySource.set(source.id, entry = { sections: source.sections ?? [], ids: new Set() });
      s.ids.forEach(id => entry.ids.add(id));
    }
  }
  return [...bySource].map(([sourceId, { sections, ids }]) => {
    const m = treeModel(sections);
    for (let i = sections.length - 1; i >= 0; i--) if (m.kids[i].length && m.kids[i].every(k => ids.has(sections[k].id))) ids.add(sections[i].id);
    return { sourceId, sectionIds: topSelected(sections, ids) };
  });
}
