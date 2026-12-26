import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { actions } from '@/keybinds';
import FirstSteps from './FirstSteps';
import HowItWorks from './HowItWorks';
import PlayerTour, { LAST_MS } from './PlayerTour';
import { playerButtons } from './buttons';
import { did, getTour, setTour, startTour, TOUR_KEY } from './state';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('someone new gets the tour, someone with books does not, and the first answer stays', () => {
  startTour(false);
  expect(getTour()).toEqual({ list: false, player: false, did: [] });
  startTour(true);
  expect(getTour().list).toBe(false);
  localStorage.clear(); startTour(true);
  expect(getTour()).toEqual({ list: true, player: true, did: [] });
  did('book'); startTour(false);
  expect(getTour()).toEqual({ list: true, player: true, did: ['book'] });
});

it('damaged settings mean no tour, and never break a page', () => {
  for (const bad of ['{', '5', '{"list":"yes","did":"book"}']) { localStorage.setItem(TOUR_KEY, bad); expect(getTour()).toEqual({ list: false, player: false, did: [] }); }
});

it('the first steps: one at a time, crossed out when done, gone when hidden', () => {
  setTour({ list: true }); const onStep = vi.fn();
  render(<FirstSteps onStep={onStep} />);
  const now = () => screen.getByRole('button', { current: 'step' });
  expect(now().textContent).toContain('Add a book');
  fireEvent.click(now()); expect(onStep).toHaveBeenCalledWith('book');
  act(() => { did('book'); did('book'); });
  expect(screen.getByRole('button', { name: 'Add a book, done' })).toBeTruthy();
  expect(now().textContent).toContain('Make a video');
  act(() => { did('video'); did('watch'); did('quiz'); });
  expect(screen.getByRole('heading').textContent).toBe('You know your way around');
  fireEvent.click(screen.getByRole('button', { name: 'Hide first steps' }));
  expect(screen.queryByLabelText('First steps')).toBeNull();
  did('book'); expect(getTour().did).toHaveLength(4);
});

const player = (ids: string[], onDone: () => void) => render(<main><header>{ids.map(id => <button key={id} data-tour={id} />)}</header><PlayerTour onDone={onDone} /></main>);
it('each button says what it does; after the last one the video starts by itself', () => {
  vi.useFakeTimers(); const done = vi.fn();
  player(['ask', 'textbook', 'sections'], done);
  expect(screen.queryByRole('button', { name: 'Quiz' })).toBeNull(); // this video has none
  for (const [id, count] of [['ask', '1 of 3'], ['textbook', '2 of 3'], ['textbook', '2 of 3']]) {
    const b = playerButtons.find(x => x.id === id)!;
    fireEvent.click(screen.getByRole('button', { name: b.name }));
    expect(screen.getByRole('heading').textContent).toBe(b.name);
    expect(screen.getByText(b.text)).toBeTruthy(); expect(screen.getByText(count)).toBeTruthy();
  }
  act(() => vi.advanceTimersByTime(LAST_MS * 2)); expect(done).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Sections' }));
  expect(screen.getByRole('button', { name: 'Start the video' })).toBeTruthy();
  act(() => vi.advanceTimersByTime(LAST_MS - 100)); expect(done).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(200)); expect(done).toHaveBeenCalledOnce();
});

it('Skip ends it at once', () => {
  const done = vi.fn(); player(['ask', 'sections'], done);
  fireEvent.click(screen.getByRole('button', { name: 'Skip' })); expect(done).toHaveBeenCalledOnce();
});

it('Settings explains every button and can show the tour again', () => {
  setTour({ list: false, did: ['watch', 'quiz'] });
  render(<HowItWorks />);
  for (const b of playerButtons) { expect(screen.getByText(b.name)).toBeTruthy(); if (b.action) expect(actions).toHaveProperty(b.action); }
  fireEvent.click(screen.getByRole('switch', { name: /First steps/ })); fireEvent.click(screen.getByRole('switch', { name: /Show me the buttons/ }));
  expect(getTour()).toEqual({ list: true, player: true, did: [] });
});
