import { useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import { MASCOT_ART, mountFilm, parseFilm, parseFilmArt, type MountedFilm, type VisibleFilmItem } from "@motion/film";
import type { Annotation } from "@motion/annotations";
import { parseTarget } from "@motion/dsl/schema";
import { subscribeKnobs } from "../devmode/knobs";
import { accent, filmLook, frameMs } from "./look";
import type { FilmScene } from "./types";

const RESIZE_MS = 180;
const PNG_PREFIX = "data:image/png;base64,";

type Props = {
  film: FilmScene;
  drawRef?: RefObject<((t: number) => void) | null>;
  annotateRef?: RefObject<((annotations: Annotation[]) => void) | null>;
  timeRef?: RefObject<number>;
  snapshotRef?: RefObject<((maxW?: number) => Promise<string | null>) | null>;
  visibleRef?: RefObject<((t: number) => VisibleFilmItem[]) | null>;
  isPlaying?: () => boolean;
  hidden?: boolean;
  onPresented?: () => void;
  onError?: (error: unknown) => void;
};

function drawAnnotations(canvas: HTMLCanvasElement, annotations: Annotation[], items: VisibleFilmItem[]) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.save();
  const scale = canvas.width / 1600;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.strokeStyle = ctx.fillStyle = accent();
  ctx.lineWidth = 5;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.font = "600 32px system-ui";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  for (const annotation of annotations) {
    const id = parseTarget(annotation.target)?.id;
    const item = items.find(item => item.id === id);
    if (!item) continue;
    const [left, top, right, bottom] = item.box;
    const x = (left + right) / 2, y = (top + bottom) / 2;
    ctx.beginPath();
    switch (annotation.kind) {
      case "circle":
        ctx.ellipse(x, y, (right - left) / 2 + 12, (bottom - top) / 2 + 12, 0, 0, 2 * Math.PI);
        ctx.stroke();
        break;
      case "highlight":
        ctx.roundRect(left - 8, top - 8, right - left + 16, bottom - top + 16, 12);
        ctx.globalAlpha = 0.16;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.stroke();
        break;
      case "arrow-to": {
        const direction = top > 86 ? -1 : 1;
        const tip = direction === -1 ? top - 8 : bottom + 8;
        ctx.moveTo(x - 46, tip + 52 * direction);
        ctx.lineTo(x, tip);
        ctx.lineTo(x - 20, tip + 5 * direction);
        ctx.moveTo(x, tip);
        ctx.lineTo(x - 4, tip + 21 * direction);
        ctx.stroke();
        break;
      }
      case "label":
        ctx.fillText(annotation.text, Math.max(12, left), top > 48 ? top - 12 : Math.min(888, bottom + 36),
          Math.max(100, 1588 - Math.max(12, left)));
        break;
    }
  }
  ctx.restore();
}

export default function FilmStage(props: Props) {
  const { film, drawRef, annotateRef, snapshotRef, visibleRef, hidden } = props;
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  const controls = useRef<{
    draw: (t: number) => void;
    annotate: (annotations: Annotation[]) => void;
    visible: (t: number) => VisibleFilmItem[];
    snapshot: (maxW?: number) => Promise<string | null>;
    activate: () => void;
    deactivate: () => void;
  } | null>(null);
  // A changed look in developer mode redraws the film in place.
  const look = useSyncExternalStore(subscribeKnobs, () => JSON.stringify(filmLook()));
  useLayoutEffect(() => { latest.current = props; });

  useLayoutEffect(() => {
    const box = host.current!;
    const sheet = parseFilm(film.sheet);
    const art = parseFilmArt(film.art + MASCOT_ART);
    type Frame = { canvas: HTMLCanvasElement; mounted: MountedFilm };
    let front: Frame | undefined;
    let pending: Frame | undefined;
    let disposed = false;
    let failedWhileHidden = false;
    let lastDraw = -Infinity;
    let drawnTime: number | undefined;
    let requested = latest.current.drawRef ? latest.current.timeRef?.current ?? 0 : 0;
    let annotations: Annotation[] = [];
    let trailing: ReturnType<typeof setTimeout> | undefined;
    let resize: ReturnType<typeof setTimeout> | undefined;

    const cancelTrailing = () => { clearTimeout(trailing); trailing = undefined; };
    const paintFrame = ({ canvas, mounted }: Frame) => {
      mounted.draw(requested);
      if (annotations.length) drawAnnotations(canvas, annotations, mounted.visible(requested));
      drawnTime = requested;
      lastDraw = performance.now();
    };
    const paint = (force = false) => {
      cancelTrailing();
      if (!front || (!force && drawnTime === requested)) return;
      paintFrame(front);
    };
    const draw = (t: number) => {
      requested = t;
      const remaining = frameMs() - (performance.now() - lastDraw);
      if (!front || !latest.current.isPlaying?.() || remaining <= 0) paint();
      else trailing ??= setTimeout(() => paint(), remaining);
    };
    const snapshot = async (maxW = 1280) => {
      if (!front) return null;
      paint();
      try {
        const src = front.canvas;
        const output = box.ownerDocument.createElement("canvas");
        const ratio = Math.min(1, maxW / src.width);
        output.width = Math.max(1, Math.round(src.width * ratio));
        output.height = Math.max(1, Math.round(src.height * ratio));
        const ctx = output.getContext("2d");
        if (!ctx) return null;
        ctx.drawImage(src, 0, 0, output.width, output.height);
        const url = output.toDataURL("image/png");
        return url.startsWith(PNG_PREFIX) ? url.slice(PNG_PREFIX.length) : null;
      } catch { return null; }
    };
    const activate = () => {
      requested = latest.current.timeRef?.current ?? requested;
      paint();
      if (front) latest.current.onPresented?.();
      else if (failedWhileHidden) void fit();
    };
    controls.current = {
      draw, snapshot, activate,
      deactivate() {
        cancelTrailing();
        if (annotations.length) drawnTime = undefined;
        annotations = [];
      },
      annotate(next) { annotations = next; paint(true); },
      visible: t => front?.mounted.visible(t) ?? [],
    };

    const fit = async () => {
      const width = Math.min(1424, Math.round(box.getBoundingClientRect().width * window.devicePixelRatio));
      const existing = pending ?? front;
      if (width < 1 || (existing && Math.abs(width / existing.canvas.width - 1) <= 0.15)) return;
      // Keep the last canvas visible while releasing the old raster cache before a new bake.
      cancelTrailing();
      pending?.mounted.destroy();
      front?.mounted.destroy();
      pending = front = undefined;
      failedWhileHidden = false;
      let candidate: Frame | undefined;
      try {
        const canvas = box.ownerDocument.createElement("canvas");
        canvas.width = width;
        canvas.height = Math.max(1, Math.round(width * 9 / 16));
        canvas.className = "block size-full";
        candidate = { canvas, mounted: mountFilm(canvas, sheet, art, film.timing, film.tex, JSON.parse(look)) };
        pending = candidate;
        await candidate.mounted.ready;
        if (disposed || pending !== candidate) return;
        cancelTrailing();
        paintFrame(candidate);
        box.replaceChildren(canvas);
        front = candidate;
        pending = undefined;
        if (latest.current.drawRef) latest.current.onPresented?.();
      } catch (error) {
        if (disposed || (candidate && pending !== candidate)) return;
        candidate?.mounted.destroy();
        pending = undefined;
        if (latest.current.drawRef) latest.current.onError?.(error);
        else failedWhileHidden = true;
      }
    };
    const observer = new ResizeObserver(() => {
      clearTimeout(resize);
      resize = setTimeout(() => { void fit(); }, RESIZE_MS);
    });
    observer.observe(box);
    void fit();
    return () => {
      disposed = true;
      observer.disconnect();
      clearTimeout(resize);
      cancelTrailing();
      pending?.mounted.destroy();
      front?.mounted.destroy();
      box.replaceChildren();
      controls.current = null;
    };
  }, [film, look]);

  useLayoutEffect(() => {
    const stage = controls.current;
    if (!stage || !drawRef) return;
    drawRef.current = stage.draw;
    if (annotateRef) annotateRef.current = stage.annotate;
    if (snapshotRef) snapshotRef.current = stage.snapshot;
    if (visibleRef) visibleRef.current = stage.visible;
    stage.activate();
    return () => {
      stage.deactivate();
      if (drawRef.current === stage.draw) drawRef.current = null;
      if (annotateRef?.current === stage.annotate) annotateRef.current = null;
      if (snapshotRef?.current === stage.snapshot) snapshotRef.current = null;
      if (visibleRef?.current === stage.visible) visibleRef.current = null;
    };
  }, [film, look, drawRef, annotateRef, snapshotRef, visibleRef]);

  return <div ref={host} role="img" aria-label="Video stage" aria-hidden={hidden || undefined}
    className="absolute inset-0 overflow-hidden" style={{ visibility: hidden ? "hidden" : undefined }} />;
}
