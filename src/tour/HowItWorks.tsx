import Icon from '@/components/Icon';
import { keyOf, playerButtons } from './buttons';
import { setTour, steps, useTour } from './state';
import './tour.css';

/** Settings: the tour in words, and the switches that show it again. */
export default function HowItWorks() {
  const tour = useTour();
  return <section aria-label="How it works">
    <div className="tl-box">
      <label className="tl-setting-row" htmlFor="tour-list"><span>First steps<small>The short list at the bottom of the sidebar.</small></span>
        <input id="tour-list" type="checkbox" role="switch" className="tl-switch" checked={tour.list} onChange={e => setTour({ list: e.target.checked, did: [] })} /></label>
      <label className="tl-setting-row" htmlFor="tour-player"><span>Show me the buttons<small>The next video you open waits while you try its buttons.</small></span>
        <input id="tour-player" type="checkbox" role="switch" className="tl-switch" checked={tour.player} onChange={e => setTour({ player: e.target.checked })} /></label>
    </div>
    <h2>From a book to a video</h2>
    <ol className="tl-box hw-steps">{steps.map((s, i) => <li key={s.id} className="tl-setting-row"><span aria-hidden className="hw-mark round">{i + 1}</span><span>{s.title}<small>{s.hint}</small></span></li>)}</ol>
    <h2>Buttons in a video</h2>
    <ul className="tl-box">{playerButtons.map(b => <li key={b.id} className="tl-setting-row"><span className="hw-mark"><Icon icon={b.icon} size={22} /></span><span>{b.name}<small>{b.text}</small></span>{keyOf(b) && <kbd>{keyOf(b)}</kbd>}</li>)}</ul>
  </section>;
}
