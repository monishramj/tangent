import { useSyncExternalStore } from 'react';

export const uiZoom = { key: 'tangent.uiZoom', min: 80, max: 150, step: 10, initial: 100 };
export const captionSize = { key: 'tangent.captionSize', min: 12, max: 28, step: 2, initial: 18 };
export type StepPreference = typeof uiZoom;

function read(p: StepPreference) {
  try {
    const value = Number(localStorage.getItem(p.key));
    if (value >= p.min && value <= p.max && (value - p.min) % p.step === 0) return value;
  } catch { /* settings unavailable */ }
  return p.initial;
}

export const stepPreference = (p: StepPreference, direction: -1 | 0 | 1) =>
  setStepPreference(p, direction ? read(p) + direction * p.step : p.initial);

export function setStepPreference(p: StepPreference, to: number) {
  const value = Math.max(p.min, Math.min(p.max, to));
  localStorage.setItem(p.key, String(value));
  window.dispatchEvent(new Event(p.key));
}

export function useStepPreference(p: StepPreference) {
  return useSyncExternalStore(listener => {
    window.addEventListener(p.key, listener);
    return () => window.removeEventListener(p.key, listener);
  }, () => read(p));
}

/** Frosted glass, on unless turned off in Settings. The page's root carries it for the CSS. */
export const GLASS_KEY = 'tangent.glass';
export function applyGlass() {
  try { document.documentElement.dataset.glass = localStorage.getItem(GLASS_KEY) ?? 'on'; } catch { /* settings unavailable */ }
}
applyGlass();
