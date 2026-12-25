import ChalkCircle from '@/components/ChalkCircle';
import Icon from '@/components/Icon';
import { setTour, steps, useTour, type Step } from './state';
import './tour.css';

/** The first four things to do, at the foot of the sidebar until they are done or hidden. */
export default function FirstSteps({ onStep }: { onStep: (step: Step) => void }) {
  const tour = useTour();
  if (!tour.list) return null;
  const next = steps.find(s => !tour.did.includes(s.id));
  return <section className="fs" aria-label="First steps">
    <div className="tl-side-label"><h2>{next ? 'First steps' : 'You know your way around'}</h2>
      <button type="button" className="tl-side-add" aria-label="Hide first steps" title="Hide. You can bring it back in Settings." onClick={() => setTour({ list: false })}><Icon icon="close" size={16} /></button></div>
    <ol>{steps.map((s, i) => { const done = tour.did.includes(s.id), now = s === next; return <li key={s.id} data-done={done || undefined}>
      <button type="button" className="tl-side-item" aria-label={done ? `${s.title}, done` : s.title} aria-current={now ? 'step' : undefined} onClick={() => onStep(s.id)}>
        <ChalkCircle size={24} turn={i} tone={done ? 'full' : now ? 'now' : 'empty'}>{done ? <Icon icon="check" size={15} /> : i + 1}</ChalkCircle>
        <span><b>{s.title}</b>{now && <small>{s.hint}</small>}</span></button></li>; })}</ol>
  </section>;
}
