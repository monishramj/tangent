import { useEffect, useId, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { drawings, type DrawingName } from './paths';

const files = import.meta.glob<string>('./art/*.webp', { eager: true, import: 'default', query: '?url' });
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Long strokes take longer, but not in proportion: a hand speeds up. */
const lengths = (paths: SVGPathElement[]) => paths.map(p => Math.sqrt(p.getTotalLength?.() || 1));

/** A baked chalk picture, uncovered along its own strokes. With `progress` it is drawn only that far (0 to 1). */
export default function Ink({ name, width, ms = 1400, delay = 0, progress, className = '', style }: {
  name: DrawingName; width: number; ms?: number; delay?: number; progress?: number; className?: string; style?: CSSProperties;
}) {
  const ref = useRef<SVGSVGElement>(null), id = useId().replace(/\W/g, ''), { size: [w, h], strokes } = drawings[name], follows = progress !== undefined;
  useLayoutEffect(() => {
    const paths = [...ref.current!.querySelectorAll<SVGPathElement>('mask path')];
    if (follows || !paths[0].animate) return;
    const long = lengths(paths), sum = long.reduce((a, b) => a + b, 0), quick = still();
    let at = delay;
    const hands = paths.map((path, i) => {
      const duration = ms * long[i] / sum, start = at;
      at += duration * .92;
      return path.animate([{ strokeDashoffset: 1.02, visibility: 'visible' }, { strokeDashoffset: 0, visibility: 'visible' }],
        { duration: quick ? 1 : duration, delay: quick ? 0 : start, easing: 'cubic-bezier(.45,0,.4,1)', fill: 'forwards' });
    });
    return () => hands.forEach(hand => hand.cancel());
  }, [name, ms, delay, follows]);
  useEffect(() => {
    if (progress === undefined) return;
    const paths = [...ref.current!.querySelectorAll<SVGPathElement>('mask path')], long = lengths(paths);
    let left = progress * long.reduce((a, b) => a + b, 0);
    paths.forEach((path, i) => {
      const part = Math.max(0, Math.min(1, left / long[i]));
      left -= long[i];
      path.style.visibility = part ? 'visible' : 'hidden';
      path.style.strokeDashoffset = String(1.02 * (1 - part));
    });
  }, [name, progress]);
  return <svg ref={ref} aria-hidden="true" className={`su-ink ${className}`} viewBox={`0 0 ${w} ${h}`} style={{ width, ...style }}>
    <mask id={id} maskUnits="userSpaceOnUse" x={-10} y={-10} width={w + 20} height={h + 20}>
      <g fill="none" stroke="#fff" strokeLinecap="round" strokeLinejoin="round">{strokes.map(([d, , k], i) =>
        <path key={i} d={d} pathLength={1} strokeWidth={k + 10} strokeDasharray={1.02} strokeDashoffset={1.02} style={{ visibility: 'hidden' }} />)}</g>
    </mask>
    <image href={files[`./art/${name}.webp`]} width={w} height={h} mask={`url(#${id})`} />
  </svg>;
}
