import { useEffect, useRef } from 'react';
import { ArrowDown01Icon } from '@hugeicons/core-free-icons';
import Icon from '@/components/Icon';
import { DETAIL_LEVELS, type DetailLevel } from '../gen/script';

const LEVELS: Record<DetailLevel, [label: string, hint: string]> = {
  overview: ['Overview', 'Key ideas only. Shortest video.'], standard: ['Standard', 'Key ideas, main definitions and examples.'],
  detailed: ['Detailed', 'Every idea, example and important caveat.'], complete: ['Complete', 'Covers everything in the section. Longest video.'],
};

/** The bar that appears once something is picked: how many, how long, how detailed, Make video. */
export default function PickDock({ count, detail, onDetail, minutesFor, starting = false, onClear, onMake }: {
  count: number; detail: DetailLevel; onDetail: (d: DetailLevel) => void; minutesFor: (d: DetailLevel) => number;
  starting?: boolean; onClear: () => void; onMake: () => void;
}) {
  const levels = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const away = (e: PointerEvent) => { if (levels.current?.open && !levels.current.contains(e.target as Node)) levels.current.open = false; };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, []);
  if (!count) return null;
  const length = (d: DetailLevel) => { const n = minutesFor(d); return n ? `about ${n} min` : ''; };
  return <div className="tl-dock" role="region" aria-label="Picked sections">
    <strong aria-live="polite">{count} {count === 1 ? 'section' : 'sections'} picked</strong>
    <details ref={levels} onKeyDown={e => { if (e.key === 'Escape' && levels.current?.open) { e.stopPropagation(); e.preventDefault(); levels.current.open = false; levels.current.querySelector('summary')?.focus(); } }}>
      <summary aria-label={`Detail level: ${LEVELS[detail][0]}${length(detail) && `, ${length(detail)}`}`}>{LEVELS[detail][0]}<span>{length(detail)}</span><Icon icon={ArrowDown01Icon} size={16} /></summary>
      <div role="radiogroup" aria-label="Detail level">{DETAIL_LEVELS.map(d => <label key={d}>
        <input type="radio" name="video-detail" value={d} checked={detail === d} aria-label={`${LEVELS[d][0]}${length(d) && `, ${length(d)}`}`} onChange={() => onDetail(d)} />
        <b>{LEVELS[d][0]}</b><span>{length(d)}</span><small>{LEVELS[d][1]}</small></label>)}</div>
    </details>
    <button className="tl-text-button" disabled={starting} onClick={onClear}>Clear</button>
    <button className="tl-go" disabled={starting} onClick={onMake}>{starting ? 'Starting…' : 'Make video'}</button>
  </div>;
}
