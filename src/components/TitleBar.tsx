import { useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isMac } from "@/keybinds";
import { devlog } from "@/devlog";

const inApp = () => !!(window as { __TAURI_INTERNALS__?: { metadata?: unknown } }).__TAURI_INTERNALS__?.metadata;
const system = () => isMac() ? "mac" : /Win/.test(navigator.platform) ? "windows" : "linux";
const act = (work: () => Promise<void>) => void work().catch(e => devlog(`window: ${String(e)}`));

/** Tells the styles which window buttons to leave room for. The Mac's own buttons keep their size when the app is zoomed. */
export function useWindowFrame(zoom: number) {
  useEffect(() => { document.documentElement.style.setProperty("--zoom", String(zoom / 100)); }, [zoom]);
  useEffect(() => {
    if (!inApp()) return;
    const root = document.documentElement, w = getCurrentWindow();
    root.dataset.os = system();
    const full = () => { void w.isFullscreen().then(on => { root.toggleAttribute("data-fullscreen", on || !!document.fullscreenElement); }, () => {}); };
    full();
    document.addEventListener("fullscreenchange", full);
    const stop = w.onResized(full);
    void stop.catch(() => {});
    return () => { document.removeEventListener("fullscreenchange", full); void stop.then(f => f(), () => {}); };
  }, []);
}

/** Windows and Linux have no system bar any more, so these are ours. The Mac keeps its own three. */
export function WindowButtons() {
  if (!inApp() || isMac()) return null;
  const w = getCurrentWindow();
  return <div className="wb">
    <button type="button" aria-label="Minimize" onClick={() => act(() => w.minimize())}><svg viewBox="0 0 12 12"><path d="M1.5 6h9" /></svg></button>
    <button type="button" aria-label="Maximize" onClick={() => act(() => w.toggleMaximize())}><svg viewBox="0 0 12 12"><rect x="1.5" y="1.5" width="9" height="9" rx="1" /></svg></button>
    <button type="button" aria-label="Close" onClick={() => act(() => w.close())}><svg viewBox="0 0 12 12"><path d="m1.5 1.5 9 9m0-9-9 9" /></svg></button>
  </div>;
}

/** The top edge of a page: drags the window, and what scrolls under it shows through faintly. */
export default function TitleBar() {
  return <div className="tl-titlebar" data-tauri-drag-region><WindowButtons /></div>;
}
