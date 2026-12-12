import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import "pixi.js/unsafe-eval"; // CSP has no 'unsafe-eval': Pixi's eval-free shader/uniform path
import { Application } from "pixi.js";
import "katex/dist/katex.min.css";
import { PAPER } from "@motion/stage/paper";
import type { Timeline } from "@motion/dsl/compile";
import type { Scene } from "@motion/dsl/schema";
import { SceneRenderer } from "@motion/stage/renderer";
import type { Annotation } from "@motion/annotations";
import { frameSchedule } from "@motion/stage/pacing";
import { displayedFrame } from "@motion/stage/board";

const css = (name: string) => name === "--fg" ? PAPER.white : PAPER.black;

// `drawRef.current(t)` is filled once Pixi is ready: update the scene to t, then render (on demand; the ticker never runs).
// `snapshotRef.current(maxW?)` resolves a base64 PNG (no `data:` prefix) of the current frame, or null: full size for the
// tutor, small (`maxW`) for checkpoint thumbnails.
// It captures the Pixi canvas only: KaTeX and gif DOM overlays are not in it.
type Props = {
  scene: Scene; timeline: Timeline; drawRef: RefObject<((t: number) => void) | null>; annotations?: Annotation[];
  gifReadyRef?: RefObject<Set<string>>; timeRef?: RefObject<number>; snapshotRef?: RefObject<((maxW?: number) => Promise<string | null>) | null>;
};
const SNAP_MAX_W = 1280; // plenty for a vision model, and keeps the prompt small

export default function Stage({ scene, timeline, drawRef, annotations, timeRef, snapshotRef, gifReadyRef }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const math = useRef<HTMLDivElement>(null);

  const app = useRef<Application | null>(null);
  const repaint = useRef<(() => void) | null>(null);
  const renderer = useRef<SceneRenderer | null>(null);
  const [ready, setReady] = useState(false);

  // Swap the canvas content and DOM overlays together before the browser can paint.
  // Each scene owns exactly one renderer, including when seeking backward.
  useLayoutEffect(() => {
    const a = app.current;
    if (!ready || !a) return;
    const clips = new Set<string>();
    if (gifReadyRef) gifReadyRef.current = clips;
    const r = new SceneRenderer(a, scene, math.current!, css, id => {
      clips.add(id);
      if (renderer.current === r) draw(last);
    });
    let last = timeRef?.current ?? 0;
    const needsFrame = frameSchedule(scene, timeline);
    const draw = (t: number) => {
      last = t;
      r.draw(displayedFrame(scene, timeline, t, clips));
    };
    const onResize = () => draw(last);
    a.renderer.on("resize", onResize);
    repaint.current = () => draw(timeRef?.current ?? last);
    drawRef.current = t => {
      if (needsFrame(last, t)) draw(t);
      else last = t;
    };
    renderer.current = r;
    // Re-render and copy in the same task: the WebGL drawing buffer is only guaranteed until the frame is presented.
    if (snapshotRef) snapshotRef.current = async (maxW = SNAP_MAX_W) => {
      try {
        draw(last);
        const src = a.canvas, k = Math.min(1, maxW / (src.width || 1));
        const out = document.createElement("canvas");
        out.width = Math.max(1, Math.round(src.width * k)); out.height = Math.max(1, Math.round(src.height * k));
        const ctx = out.getContext("2d");
        if (!ctx) return null;
        ctx.drawImage(src, 0, 0, out.width, out.height);
        const url = out.toDataURL("image/png");
        return url.startsWith("data:image/png;base64,") ? url.slice("data:image/png;base64,".length) : null;
      } catch { return null; }
    };
    return () => {
      a.renderer.off("resize", onResize);
      drawRef.current = null;
      repaint.current = null;
      renderer.current = null;
      if (snapshotRef) snapshotRef.current = null;
      r.destroy();
    };
  }, [ready, scene, timeline, drawRef, timeRef, snapshotRef, gifReadyRef]);

  useLayoutEffect(() => {
    renderer.current?.setAnnotations(annotations ?? []);
    repaint.current?.();
  }, [ready, scene, timeline, annotations, drawRef, timeRef]);

  // Declared after the renderer effect so unmount destroys the renderer first, then the app.
  // One Pixi app for the Stage's life; scene changes swap only the renderer (no destroy/re-init, no blank frame).
  useEffect(() => {
    const a = new Application();
    let inited = false, dead = false; // StrictMode runs effect, cleanup, effect: drop the first init
    // Bound the drawing buffer on large displays with few CPU cores. CSS
    // dimensions and DOM math stay at their original resolution.
    const lowPower = navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4;
    const box = host.current!;
    const dimensions = () => {
      const width = box.clientWidth || 1, height = box.clientHeight || 1;
      const resolution = lowPower ? Math.min(1, Math.sqrt(1_280 * 720 / (width * height))) : 1;
      return { width, height, resolution };
    };
    a.init({ background: css("--bg"), ...dimensions(), autoDensity: true, antialias: true, autoStart: false }).then(() => {
      inited = true;
      if (dead) return a.destroy(true);
      host.current!.insertBefore(a.canvas, math.current);
      app.current = a;
      setReady(true);
    });
    // Measure the video itself so opening the side panel does not force a
    // small canvas to render at the resolution of a much larger window.
    let resizeFrame = 0;
    const ro = new ResizeObserver(() => {
      if (!resizeFrame) resizeFrame = requestAnimationFrame(() => {
        resizeFrame = 0;
        if (!inited || dead) return;
        const { width, height, resolution } = dimensions();
        a.renderer.resize(width, height, resolution);
      });
    });
    ro.observe(host.current!);
    return () => { dead = true; cancelAnimationFrame(resizeFrame); ro.disconnect(); app.current = null; if (inited) a.destroy(true); };
  }, []);

  return (
    <div ref={host} role="img" aria-label="Video stage" className="absolute inset-0">
      <div ref={math} className="pointer-events-none absolute inset-0 overflow-hidden" />
    </div>
  );
}
