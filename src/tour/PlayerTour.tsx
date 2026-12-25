import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import ChalkCircle from '@/components/ChalkCircle';
import Icon from '@/components/Icon';
import { keyOf, playerButtons, type TourButton } from './buttons';
import './tour.css';

type Spot = TourButton & { x: number; y: number };
/** Time to read the last explanation before the video starts by itself. */
export const LAST_MS = 4500;

/** Over the first video, before it starts: every button is ringed, and pressing one says what it does. */
export default function PlayerTour({ onDone }: { onDone: () => void }) {
  const root = useRef<HTMLDivElement>(null), words = useRef<HTMLDivElement>(null);
  const [spots, setSpots] = useState<Spot[]>([]);
  const [now, setNow] = useState<string>();
  const [pressed, setPressed] = useState<string[]>([]);
  const [arrow, setArrow] = useState('');
  // The rings sit on the player's own buttons, wherever those are now. A quiz can still arrive while the video is being made.
  useLayoutEffect(() => {
    const player = root.current!.parentElement!;
    const measure = () => {
      const box = player.getBoundingClientRect();
      const next = playerButtons.flatMap(b => {
        const at = player.querySelector(`[data-tour="${b.id}"]`)?.getBoundingClientRect();
        return at ? [{ ...b, x: at.left - box.left + at.width / 2, y: at.top - box.top + at.height / 2 }] : [];
      });
      setSpots(old => JSON.stringify(old) === JSON.stringify(next) ? old : next);
    };
    measure();
    const size = new ResizeObserver(measure), added = new MutationObserver(measure);
    size.observe(player); added.observe(player.querySelector('header')!, { childList: true, subtree: true });
    return () => { size.disconnect(); added.disconnect(); };
  }, []);
  useEffect(() => root.current!.focus({ preventScroll: true }), []);

  const spot = spots.find(s => s.id === now), left = spots.filter(s => !pressed.includes(s.id)).length;
  const finished = spots.length > 0 && !left;
  const done = useRef(onDone); done.current = onDone;
  useEffect(() => {
    if (!finished) return;
    const timer = setTimeout(() => done.current(), LAST_MS);
    return () => clearTimeout(timer);
  }, [finished, now]);

  // A chalk arrow from the words round to the button they are about, straight at it so it can't mean the one beside.
  useLayoutEffect(() => {
    if (!spot) return setArrow('');
    const box = words.current!, w = box.offsetWidth / 2 + 10, h = box.offsetHeight / 2 + 10, cx = box.offsetLeft, cy = box.offsetTop;
    const right = spot.x > cx ? 1 : -1, down = spot.y > cy ? 1 : -1, beside = Math.abs(spot.x - cx) > w + 30;
    const [ax, ay] = beside ? [cx + right * w, cy + down * 12] : [cx + right * 30, cy + down * h], [bx, by] = [spot.x, spot.y - down * 34];
    if ((by - ay) * down < 40) return setArrow(''); // no room: the ring says enough
    const turn = down * Math.PI / 2, tip = (a: number) => `${bx - 17 * Math.cos(turn + a)} ${by - 17 * Math.sin(turn + a)}`;
    setArrow(`M${ax} ${ay}Q${bx} ${beside ? ay + down * 10 : ay + (by - ay) * .3} ${bx} ${by}M${tip(.5)}L${bx} ${by}L${tip(-.45)}`);
  }, [spot]);

  return <div ref={root} role="dialog" aria-modal="true" aria-label="What the buttons do" tabIndex={-1} className="pt fade-in">
    {arrow && <svg aria-hidden className="pt-arrow"><filter id="pt-chalk" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence baseFrequency=".7" numOctaves="2" seed="4" /><feDisplacementMap in="SourceGraphic" scale="3.2" /></filter>
      <path key={arrow} d={arrow} pathLength={1} filter="url(#pt-chalk)" /></svg>}
    <div ref={words} className="pt-words">
      <div key={now ?? ''} aria-live="polite" className="fade-in">
        <h2>{spot?.name ?? 'What do the buttons do?'}</h2>
        <p>{spot?.text ?? 'Press each ringed button to find out. The video waits.'}</p>
        {spot && keyOf(spot) && <p className="pt-key">Or press <kbd>{keyOf(spot)}</kbd></p>}
      </div>
      <div className="pt-foot">
        {pressed.length > 0 && <span>{finished ? 'That was all of them' : `${pressed.length} of ${spots.length}`}</span>}
        {finished ? <button type="button" className="tl-primary" onClick={onDone}>Start the video</button>
          : <button type="button" className="tl-text-button" onClick={onDone}>Skip</button>}
      </div>
    </div>
    {spots.map((s, i) => <button key={s.id} type="button" aria-label={s.name} aria-pressed={pressed.includes(s.id)} className="pt-button" style={{ left: s.x, top: s.y, '--i': i } as React.CSSProperties}
      onClick={() => { setNow(s.id); setPressed(p => p.includes(s.id) ? p : [...p, s.id]); }}>
      <ChalkCircle size={40} turn={i} tone={s.id === now ? 'now' : pressed.includes(s.id) ? 'full' : 'empty'}><Icon icon={s.icon} size={21} /></ChalkCircle></button>)}
  </div>;
}
