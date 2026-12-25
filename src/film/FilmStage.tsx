import { useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import { MASCOT_ART, mountFilm, parseFilm, parseFilmArt, type MountedFilm, type Pace, type VisibleFilmItem } from "@motion/film";
import type { Annotation } from "@motion/annotations";
import { parseTarget } from "@motion/dsl/schema";
import { subscribeKnobs } from "../devmode/knobs";
import { accent, filmLook, frameMs } from "./look";
import { autoVideoWidth, videoQualityAttempts, type VideoQuality, type VideoQualityStatus } from "./videoQuality";
import type { FilmScene } from "./types";

const RESIZE_MS = 180;
/** Every second refresh of a usual screen: enough for the camera's slow drift, and all that a slow computer can keep up with evenly. */
const HALF_MS = 28;
/** Average time between the player's frames, and until when this computer counts as too slow for every one of them. */
let lag = 16, lastCall = 0, slowUntil = 0;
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
  /** Seen before and kept for going back: nothing more is drawn for it. */
  keep?: boolean;
  quality?: VideoQuality;
  onQuality?: (status: VideoQualityStatus) => void;
  onPresented?: () => void;
  /** True once there is a picture to show, also while hidden; false when it is taken down. */
  onReady?: (ready: boolean) => void;
  /** Every picture of the current scene is done, so the next one may be prepared. */
  onSettled?: () => void;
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
    fit: () => Promise<void>;
    deactivate: () => void;
  } | null>(null);
  // A changed look in developer mode redraws the film in place.
  const look = useSyncExternalStore(subscribeKnobs, () => JSON.stringify(filmLook()));
  useLayoutEffect(() => { latest.current = props; });

  useLayoutEffect(() => {
    const box = host.current!;
    const sheet = parseFilm(film.sheet);
    const art = parseFilmArt(film.art + MASCOT_ART);
    type Frame = { canvas: HTMLCanvasElement; mounted: MountedFilm; status: VideoQualityStatus };
    let front: Frame | undefined;
    let pending: Frame | undefined;
    let request: { width: number; quality: VideoQuality } | undefined;
    let disposed = false;
    let failedWhileHidden = false;
    let settled = false;
    let lastDraw = -Infinity;
    let drawnTime: number | undefined;
    let requested = latest.current.drawRef ? latest.current.timeRef?.current ?? 0 : 0;
    let annotations: Annotation[] = [];
    let sharper: ReturnType<typeof setInterval> | undefined;
    let resize: ReturnType<typeof setTimeout> | undefined;

    const paintFrame = ({ canvas, mounted }: Frame) => {
      mounted.draw(requested);
      if (annotations.length) drawAnnotations(canvas, annotations, mounted.visible(requested));
      drawnTime = requested;
      lastDraw = performance.now();
    };
    const paint = (force = false) => {
      if (!front || (!force && drawnTime === requested)) return;
      paintFrame(front);
    };
    const draw = (t: number) => {
      requested = t;
      if (!front) return;
      if (latest.current.isPlaying?.()) {
        // In step with the screen, never on a timer in between: uneven frames look worse than fewer.
        const now = performance.now();
        lag = lag * .9 + Math.min(100, now - lastCall) * .1;
        lastCall = now;
        if (lag > 24 && now > slowUntil) { slowUntil = now + 60_000; lag = 16; }
        if (now - lastDraw < (now < slowUntil || !front.mounted.moving(t) ? Math.max(HALF_MS, frameMs()) : frameMs())) return;
      }
      paint();
    };
    const snapshot = async (maxW = 1280) => {
      if (!front) return null;
      paint();
      const output = box.ownerDocument.createElement("canvas");
      try {
        const src = front.canvas;
        const ratio = Math.min(1, maxW / src.width);
        output.width = Math.max(1, Math.round(src.width * ratio));
        output.height = Math.max(1, Math.round(src.height * ratio));
        const ctx = output.getContext("2d");
        if (!ctx) return null;
        ctx.drawImage(src, 0, 0, output.width, output.height);
        const url = output.toDataURL("image/png");
        return url.startsWith(PNG_PREFIX) ? url.slice(PNG_PREFIX.length) : null;
      } catch { return null; }
      finally { output.width = output.height = 0; }
    };
    const present = (frame: Frame) => {
      latest.current.onQuality?.(frame.status);
      latest.current.onPresented?.();
    };
    const activate = () => {
      requested = latest.current.timeRef?.current ?? requested;
      paint();
      if (front) { present(front); if (settled) latest.current.onSettled?.(); }
      else if (failedWhileHidden) { request = undefined; void fit(); }
    };
    const release = (canvas?: HTMLCanvasElement) => {
      if (canvas) canvas.width = canvas.height = 0;
    };
    /** The scene on screen first; beside a playing film only as much as fits between its frames. */
    const pace = (): Pace => latest.current.keep ? "wait"
      : latest.current.isPlaying?.() && (front || !latest.current.drawRef) ? "gentle" : "full";
    const fit = async () => {
      const quality = latest.current.quality ?? "Auto";
      const cssWidth = box.getBoundingClientRect().width;
      const automaticWidth = autoVideoWidth(cssWidth, window.devicePixelRatio);
      const attempts = videoQualityAttempts(quality, automaticWidth);
      const width = attempts[0].width;
      if (cssWidth <= 0 || width < 1 || (request?.quality === quality &&
        (quality !== "Auto" || Math.abs(width / request.width - 1) <= 0.15))) return;
      const thisRequest = request = { quality, width };
      settled = false;
      // Keep just the last screen image while freeing its raster bank before the new bake.
      clearInterval(sharper);
      pending?.mounted.destroy();
      release(pending?.canvas);
      front?.mounted.destroy();
      pending = front = undefined;
      failedWhileHidden = false;
      let error: unknown;
      for (const attempt of attempts) {
        if (attempt.width < 1) continue;
        const canvas = box.ownerDocument.createElement("canvas");
        try {
          canvas.width = attempt.width;
          canvas.height = Math.max(1, Math.round(attempt.width * 9 / 16));
          if (canvas.width !== attempt.width || !canvas.height) throw new Error("This canvas size is unavailable.");
          canvas.className = "block size-full";
          const candidate: Frame = {
            canvas,
            status: {
              requested: quality, applied: attempt.quality, width: attempt.width,
              ...(quality !== attempt.quality ? { notice: `Using ${attempt.quality === "Auto" ? "a lower quality" : attempt.quality}. This video could not draw at ${quality}.` } : {}),
            },
            mounted: mountFilm(canvas, sheet, art, film.timing, film.tex, {
              ...JSON.parse(look), live: { pace, at: () => requested }, ...(quality !== "Auto" ? { strictRasters: true } : {}),
            }),
          };
          pending = candidate;
          await candidate.mounted.usable;
          if (disposed || request !== thisRequest) return;
          paintFrame(candidate);
          release(box.querySelector("canvas") ?? undefined);
          box.replaceChildren(canvas);
          front = candidate;
          pending = undefined;
          latest.current.onReady?.(true);
          if (latest.current.drawRef) present(candidate);
          // Paused, nothing else would show what is drawn later.
          sharper = setInterval(() => { if (latest.current.drawRef && !latest.current.isPlaying?.()) paint(true); }, 200);
          await candidate.mounted.ready;
          if (disposed || request !== thisRequest) return;
          clearInterval(sharper);
          settled = true;
          if (latest.current.drawRef) { if (!latest.current.isPlaying?.()) paint(true); latest.current.onSettled?.(); }
          return;
        } catch (failure) {
          if (disposed || request !== thisRequest) return;
          clearInterval(sharper);
          pending?.mounted.destroy();
          if (front) { front.mounted.destroy(); front = undefined; } // its picture stays until the next try is there
          else release(canvas);
          pending = undefined;
          error = failure;
        }
      }
      if (latest.current.drawRef) latest.current.onError?.(error);
      else failedWhileHidden = true;
    };
    controls.current = {
      draw, snapshot, activate, fit,
      deactivate() {
        if (annotations.length) drawnTime = undefined;
        annotations = [];
      },
      annotate(next) { annotations = next; paint(true); },
      visible: t => front?.mounted.visible(t) ?? [],
    };

    const observer = new ResizeObserver(() => {
      clearTimeout(resize);
      resize = setTimeout(() => { void fit(); }, RESIZE_MS);
    });
    observer.observe(box);
    void fit();
    return () => {
      disposed = true;
      latest.current.onReady?.(false);
      observer.disconnect();
      clearTimeout(resize);
      clearInterval(sharper);
      pending?.mounted.destroy();
      front?.mounted.destroy();
      release(pending?.canvas);
      release(box.querySelector("canvas") ?? undefined);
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

  useLayoutEffect(() => { void controls.current?.fit(); }, [props.quality]);

  return <div ref={host} role="img" aria-label="Video stage" aria-hidden={hidden || undefined}
    className="absolute inset-0 overflow-hidden" style={{ visibility: hidden ? "hidden" : undefined }} />;
}
