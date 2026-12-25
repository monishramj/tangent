import { plainError } from '../plainError';
import { isPhotoSource, MAX_TRANSCRIBE_PAGES, readerName, TRANSCRIPTION_LABEL } from "../gen/transcribe";
import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '@/components/Icon';
import ChalkPlaceholder from "@/components/ChalkPlaceholder";
import PdfProblem from '@/components/PdfProblem';
import Page from '@/player/PdfPage';
import type { Passage, RenderPage } from '@/follow/types';
import { DETAIL_LEVELS, estimateMinutesFor, type DetailLevel } from '../gen/script';
import type { LoadProgress } from '../library';
import { preparationLabel, type IngestItem } from './ingestQueue';
import type { VideoBundle } from '../storage/videos';
import { isOfficeSource } from '../storage/library';
import { pdfPage, topSelected, type SectionRef } from './api';
import { Cover, kindLabel, type SourceSummary } from './LibraryView';
import VideoList, { durationLabel } from './VideoList';
import type { Drawing } from './drawings';
import { courseMap } from './course';
import { PageHead } from './Shell';
import SectionPicker from './SectionPicker';
import PickDock from './PickDock';
import { usePdfDocument } from './pdfRecovery';

export type SourceViewProps = {
  source: SourceSummary; sections: SectionRef[]; videos: VideoBundle[];
  /** Where this file lives (Home, course, folder); each one opens that page. */
  crumbs?: { label: string; onClick: () => void }[];
  onOpenVideo: (video: VideoBundle) => void;
  onGenerate: (ids: string[], detail: DetailLevel) => void | Promise<void>;
  drawing?: Drawing;
  /** Sections already ticked when the page opens. */
  seedSelection?: string[];
  renderPage?: RenderPage;
  onDeleteVideo?: (id: string) => void | Promise<void>;
  passages?: Passage[];
  initialDetail?: DetailLevel; onDetailChange?: (detail: DetailLevel) => void;
  /** Markdown of one section plus descendants (length estimate). */
  sectionMarkdown?: (id: string) => string;
  /** Scanned PDF read by text recognition: offer a page-by-page Claude read (handwriting). */
  scan?: { pages: number; onRead: () => void };
  preparation?: IngestItem<unknown>; loading?: string; progress?: LoadProgress; error?: string; cleanupPending?: boolean; warning?: string; onRetryCleanup?: () => void;
};
export function pages(section: SectionRef) {
  if (!section.anchors.length) return '';
  const nums = section.anchors.map(a => a.page), lo = Math.min(...nums), hi = Math.max(...nums);
  return lo === hi ? `p. ${lo}` : `pp. ${lo}-${hi}`;
}

export default function SourceView(props: SourceViewProps) {
  const { source, sections, videos } = props;
  const textSource = isOfficeSource(source.pdfPath) || isPhotoSource(source.pdfPath);
  const [tab, setTab] = useState<'sections' | 'pdf'>('sections');
  const [selected, setSelected] = useState<Set<string>>(() => new Set(props.seedSelection ?? []));
  const [detail, setDetail] = useState<DetailLevel>(props.initialDetail ?? 'standard');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setTab('sections'); setSelected(new Set(props.seedSelection ?? [])); setError(''); }, [source.id, props.seedSelection]);
  const ids = useMemo(() => topSelected(sections, selected), [sections, selected]);
  const minutes = useMemo(() => {
    const parts = ids.map(id => ({ title: sections.find(s => s.id === id)?.title ?? id, markdown: props.sectionMarkdown?.(id) ?? "" }));
    return new Map(DETAIL_LEVELS.map(d => [d, parts.length ? estimateMinutesFor(parts, d) : 0]));
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  const made = useMemo(() => new Map(courseMap([{ ...source, sections }], videos)[0].rows.flatMap(r => r.video ? [[r.section.id, r.video] as const] : [])), [source, sections, videos]);
  const count = ids.length;
  const generate = async () => {
    if (!count || generating) return;
    setGenerating(true); setError('');
    try { await props.onGenerate(ids, detail); } catch (e) { setError(`Couldn't make the video. ${plainError(e)}`); }
    finally { setGenerating(false); }
  };
  return <div className="tl-page">
    <PageHead title={source.name} crumbs={props.crumbs} icon={<Cover source={source} />}
      meta={[kindLabel(source), !props.loading && `${sections.length} ${sections.length === 1 ? 'section' : 'sections'}`, props.preparation && preparationLabel(props.preparation)].filter(Boolean).join(', ')} />
    {(error || props.error) && <p className="tl-error" role="alert">{error || props.error}</p>}
    {isPhotoSource(source.pdfPath) && !!props.passages?.length && <p className="tl-empty">{TRANSCRIPTION_LABEL}</p>}
    {props.scan && <ScanOffer {...props.scan} />}
    <div className="tl-tabs" role="tablist" aria-label="Source view">
      {(['sections', 'pdf'] as const).map(value => <button id={`source-tab-${value}`} key={value} role="tab" aria-selected={tab === value} aria-controls={`source-panel-${value}`} tabIndex={tab === value ? 0 : -1}
        onClick={() => setTab(value)} onKeyDown={e => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) { e.preventDefault(); const next = e.key === 'Home' ? 'sections' : e.key === 'End' ? 'pdf' : value === 'pdf' ? 'sections' : 'pdf'; setTab(next); document.getElementById(`source-tab-${next}`)?.focus(); } }}>{value === 'sections' ? 'Sections' : textSource ? 'Source' : 'Original PDF'}</button>)}
    </div>
    <div className="tl-cols"><section>
      {tab === 'sections' ? <div role="tabpanel" id="source-panel-sections" aria-labelledby="source-tab-sections">
        {props.loading ? <div className="tl-loading">
          {props.progress ? <><progress className="tl-bar" aria-label="Reading PDF" value={props.progress.fraction} max={1} /><p>{props.progress.label}</p></> : <p className="fade-in fade-in-late">{props.loading}</p>}
          <ChalkPlaceholder label={props.loading} shape="row" count={5} />
        </div> : <div className="fade-in">
          {props.cleanupPending && <p className="tl-status" role="status">Tidying section titles…</p>}
          {!props.cleanupPending && props.warning && <p className="tl-status" role="status">{props.warning}</p>}
          {props.onRetryCleanup && !props.cleanupPending && <button className="tl-quiet" onClick={props.onRetryCleanup}>{props.sections.length ? 'Retry section titles' : 'Retry PDF'}</button>}
          {sections.length ? <div className="tl-list-head"><span>Tick sections to make a video of them.</span><button className="tl-text-button" onClick={() => setSelected(selected.size === sections.length ? new Set() : new Set(sections.map(s => s.id)))}>{selected.size === sections.length ? 'Clear all' : 'Select all'}</button></div>
            : !props.error && <p className="tl-empty">No sections found in this PDF. You can still view the original.</p>}
          <SectionPicker rows={sections.map(section => { const video = made.get(section.id); return { id: section.id, title: section.title, level: section.level, pages: pages(section), video: video && { title: video.title, length: durationLabel(video), onOpen: () => props.onOpenVideo(video) } }; })} selected={selected} onChange={setSelected} />
        </div>}
      </div> : <div role="tabpanel" id="source-panel-pdf" aria-labelledby="source-tab-pdf" className="tl-pdf-panel">
        {textSource ? <>{isPhotoSource(source.pdfPath) && !!props.passages?.length && <p>{TRANSCRIPTION_LABEL}</p>}{props.loading && !props.passages?.length
          ? <ChalkPlaceholder label={props.loading} shape="line" count={4} className="p-4" />
          : <SourceText passages={props.passages ?? []} />}</> : <PdfPages key={source.pdfPath} source={source} renderPage={props.renderPage ?? pdfPage} />}
      </div>}
    </section><aside><h2>Videos from this file</h2>
      {videos.length ? <VideoList layout="stack" videos={videos} drawing={props.drawing} onOpen={props.onOpenVideo} onDelete={props.onDeleteVideo} label="Videos from this file" /> : <p className="tl-empty">None yet. Every video you make from it shows up here.</p>}</aside></div>
    {tab === 'sections' && !props.loading && <PickDock count={count} detail={detail} onDetail={d => { setDetail(d); props.onDetailChange?.(d); }} minutesFor={d => minutes.get(d) ?? 0} starting={generating} onClear={() => setSelected(new Set())} onMake={() => void generate()} />}
  </div>;
}

function ScanOffer({ pages, onRead }: { pages: number; onRead: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const fits = pages <= MAX_TRANSCRIBE_PAGES, ai = readerName();
  return <div className="tl-note-box" role="note"><span><strong>This PDF is a scan.</strong>{fits ? ` Handwritten notes read better with ${ai}.` : ` Text recognition read it; ${ai} can read handwriting in PDFs up to ${MAX_TRANSCRIBE_PAGES} pages.`}</span>
    {fits && (confirm ? <><small>{ai} will read {pages} {pages === 1 ? 'page' : 'pages'}. This uses your {ai} limit.</small><button className="tl-primary" onClick={onRead}>Read {pages} {pages === 1 ? 'page' : 'pages'}</button><button className="tl-text-button" onClick={() => setConfirm(false)}>Cancel</button></>
      : <button className="tl-quiet" onClick={() => setConfirm(true)}>Read with {ai}</button>)}</div>;
}

function SourceText({ passages }: { passages: Passage[] }) {
  if (!passages.length) return <p className="tl-empty">No text in this file yet.</p>;
  return <div aria-label="Source text" className="fade-in space-y-3 overflow-auto p-4 text-sm leading-6 whitespace-pre-wrap">
    {passages.map(p => <p key={p.id} data-passage={p.id}>{p.markdown}</p>)}
  </div>;
}

function PdfPages({ source, renderPage }: { source: SourceSummary; renderPage: RenderPage }) {
  const scroller = useRef<HTMLDivElement>(null);
  const { count, failure, findFile } = usePdfDocument(source.pdfPath, source.pageCount);
  const [aspect, setAspect] = useState(0.75);
  const [width, setWidth] = useState(360);
  const [dark, setDark] = useState(() => {
    try { return localStorage.getItem('tangent.pdfDark') !== 'false'; } catch { return true; }
  });
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    let timer: ReturnType<typeof setTimeout>;
    const measure = () => {
      if (!root.clientWidth) return;
      const next = Math.min(900, Math.max(1, root.clientWidth - 24));
      root.style.setProperty('--page-w', `${next}px`);
      clearTimeout(timer);
      timer = setTimeout(() => setWidth(next), 250);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => { observer.disconnect(); clearTimeout(timer); };
  }, [count]);
  return <>
    <div className="tl-pdf-tools"><button type="button" className="tl-icon-button" aria-label="Dark pages" title={dark ? 'Original colors' : 'Dark pages'} aria-pressed={dark}
      onClick={() => { const next = !dark; setDark(next); try { localStorage.setItem('tangent.pdfDark', String(next)); } catch { /* Storage can be unavailable. */ } }}>
      <Icon icon={dark ? "sun" : "moon"} size={18} />
    </button></div>
    {failure ? <div className="tl-pdf-empty"><Icon icon="file" size={34} /><PdfProblem path={source.pdfPath} failure={failure} findFile={findFile} /></div>
      : count ? <div ref={scroller} aria-label="Original PDF pages" tabIndex={0} className={`tl-pdf-pages${dark ? ' tl-pdf-dark' : ''}`} style={{ '--page-w': '360px' } as React.CSSProperties}>
        {Array.from({ length: count }, (_, i) => <Page key={`${source.pdfPath}:${i + 1}`} path={source.pdfPath} page={i + 1} first={i === 0} aspect={aspect} width={width} onAspect={setAspect} root={scroller} renderPage={renderPage} />)}
      </div> : <ChalkPlaceholder label="Loading PDF pages" shape="page" className="tl-pdf-placeholder" />}
  </>;
}
