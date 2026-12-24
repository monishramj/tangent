import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import FilmStage from "@/film/FilmStage";
import type { FilmScene } from "@/film/types";
import cacheSheet from "../../packages/motion/src/film/fixtures/cache-motion.txt?raw";
import cacheArt from "../../packages/motion/src/film/fixtures/cache-art.txt?raw";
import cacheTiming from "../../packages/motion/src/film/fixtures/cache-timing.json";
import vaxSheet from "../../packages/motion/src/film/fixtures/vax-motion.txt?raw";
import vaxArt from "../../packages/motion/src/film/fixtures/vax-art.txt?raw";
import vaxTiming from "../../packages/motion/src/film/fixtures/vax-timing.json";
import derivSheet from "../../packages/motion/src/film/fixtures/deriv-motion.txt?raw";
import derivArt from "../../packages/motion/src/film/fixtures/deriv-art.txt?raw";
import derivTiming from "../../packages/motion/src/film/fixtures/deriv-timing.json";
import derivTex from "../../packages/motion/src/film/fixtures/deriv-tex.json";
import "@/index.css";

const films = {
  Cache: { sheet: cacheSheet, art: cacheArt, timing: cacheTiming, tex: {} },
  Vaccination: { sheet: vaxSheet, art: vaxArt, timing: vaxTiming, tex: {} },
  Derivatives: { sheet: derivSheet, art: derivArt, timing: derivTiming, tex: derivTex },
} as unknown as Record<string, FilmScene>;

function FilmPreview() {
  const [name, setName] = useState("Cache");
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const drawRef = useRef<((t: number) => void) | null>(null);
  const timeRef = useRef(0);
  const film = films[name];
  const end = film.timing.segs[film.timing.segs.length - 1]?.[1] ?? 0;
  const show = (t: number) => {
    timeRef.current = t;
    drawRef.current?.(t);
    setTime(t);
  };
  useEffect(() => {
    if (!playing) return;
    const start = performance.now() - timeRef.current * 1000;
    let frame = requestAnimationFrame(function tick(now) {
      const t = Math.min(end, (now - start) / 1000);
      show(t);
      if (t < end) frame = requestAnimationFrame(tick);
      else setPlaying(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, end]);
  return <main className="mx-auto max-w-5xl p-4 text-fg">
    <div className="relative aspect-video overflow-hidden bg-bg">
      <FilmStage key={name} film={film} drawRef={drawRef} timeRef={timeRef} isPlaying={() => playing} />
    </div>
    <div className="mt-4 flex items-center gap-4">
      <select aria-label="Film" value={name} onChange={e => { setPlaying(false); show(0); setName(e.target.value); }}>
        {Object.keys(films).map(id => <option key={id}>{id}</option>)}
      </select>
      <button onClick={() => { if (!playing && time >= end) show(0); setPlaying(!playing); }}>
        {playing ? "Pause" : "Play"}
      </button>
      <input className="flex-1" aria-label="Time" type="range" min={0} max={end} step={0.01} value={time}
        onChange={e => { setPlaying(false); show(Number(e.target.value)); }} />
      <output>{time.toFixed(2)} s</output>
    </div>
  </main>;
}

createRoot(document.getElementById("root")!).render(<FilmPreview />);
