import { useSyncExternalStore } from "react";
import { MASCOT_ART, mountFilm, parseFilm, parseFilmArt, type VisibleFilmItem } from "@motion/film";
import { filmLook } from "@/film/look";
import type { FilmScene } from "@/film/types";
import type { JsonStore } from "@/storage/store";
import type { VideoBundle } from "@/storage/videos";
import { devlog } from "@/devlog";

// One picture per video, taken from the film itself: drawn once, stored next to the library, then only read.
const W = 640, FILM_W = 1600, FILM_H = 900;
const urls = new Map<string, string | null>();
/** What each video's picture was last tried from, so a failed or finished one is not tried again. */
const tried = new Map<string, string>();
/** Deleted videos: a picture still being drawn for one is dropped. */
const gone = new Set<string>();
const listeners = new Set<() => void>();
type Stored = { of: string; url: string };
export const thumbKey = (videoId: string) => `thumb-${videoId}`;

/** The scene with the most drawn on it, among the first few: the opening scenes say what the video is about. */
export function thumbScene(video: VideoBundle) {
  let best: VideoBundle["scenes"][number] | undefined, most = 0;
  for (const scene of video.scenes.filter(s => s.film).slice(0, 5)) {
    const drawn = (scene.film!.art.match(/<svg/g)?.length ?? 0) * 2 + scene.film!.sheet.split("\n").length;
    if (drawn > most) { best = scene; most = drawn; }
  }
  return best;
}

/** A 16:9 window around everything on screen, so the drawing still reads at card size. Never closer than 1.6×. */
export function cropTo(items: Pick<VisibleFilmItem, "box">[]): [x: number, y: number, w: number, h: number] {
  if (!items.length) return [0, 0, FILM_W, FILM_H];
  const pad = 50;
  const left = Math.max(0, Math.min(...items.map(i => i.box[0])) - pad), top = Math.max(0, Math.min(...items.map(i => i.box[1])) - pad);
  const right = Math.min(FILM_W, Math.max(...items.map(i => i.box[2])) + pad), bottom = Math.min(FILM_H, Math.max(...items.map(i => i.box[3])) + pad);
  const w = Math.min(FILM_W, Math.max(FILM_W / 1.6, right - left, (bottom - top) * 16 / 9)), h = w * 9 / 16;
  const place = (mid: number, size: number, full: number) => Math.max(0, Math.min(full - size, mid - size / 2));
  return [place((left + right) / 2, w, FILM_W), place((top + bottom) / 2, h, FILM_H), w, h];
}

/** A still of one film scene, at its fullest moment. */
export async function filmPicture(film: FilmScene, durationSec: number, width = W) {
  const canvas = document.createElement("canvas");
  canvas.width = 1280; canvas.height = 720;
  const mounted = mountFilm(canvas, parseFilm(film.sheet), parseFilmArt(film.art + MASCOT_ART), film.timing, film.tex, filmLook());
  try {
    await mounted.ready;
    let at = 0, seen: VisibleFilmItem[] = [];
    for (const part of [.95, .8, .65, .5]) {
      const items = mounted.visible(durationSec * part);
      if (items.length > seen.length) { at = durationSec * part; seen = items; }
    }
    mounted.draw(at);
    const out = document.createElement("canvas");
    out.width = width; out.height = width * 9 / 16;
    const [x, y, w, h] = cropTo(seen), k = canvas.width / FILM_W;
    out.getContext("2d")!.drawImage(canvas, x * k, y * k, w * k, h * k, 0, 0, out.width, out.height);
    return out.toDataURL("image/jpeg", .86);
  } finally { mounted.destroy(); }
}

/** Fill in missing pictures one at a time, with a rest between drawings. Stops when `signal` aborts. */
export async function prepareThumbs(videos: VideoBundle[], store: JsonStore, signal: AbortSignal, draw = (scene: NonNullable<ReturnType<typeof thumbScene>>) => filmPicture(scene.film!, scene.durationSec)) {
  for (const video of videos) {
    const scene = thumbScene(video);
    if (!scene) continue; // older videos keep the course drawing
    const of = `olive:${scene.sceneId}:${scene.film!.sheet.length}:${scene.film!.art.length}`;
    if (tried.get(video.id) === of) continue;
    const saved = await store.read<Stored>(thumbKey(video.id)).catch(() => null);
    if (signal.aborted) return;
    let url = saved?.of === of ? saved.url : "";
    if (!url) {
      await new Promise(resolve => setTimeout(resolve, 250));
      if (signal.aborted) return;
      try {
        url = await draw(scene);
        if (gone.has(video.id)) continue;
        await store.write(thumbKey(video.id), { of, url } satisfies Stored).catch(() => {});
      } catch (e) { devlog(`thumbnail failed ${video.id}: ${String(e)}`); }
    }
    tried.set(video.id, of);
    urls.set(video.id, url || null); listeners.forEach(f => f());
  }
}
export function forgetThumb(videoId: string, store: JsonStore) {
  gone.add(videoId); urls.delete(videoId); tried.delete(videoId);
  void store.remove(thumbKey(videoId)).catch(() => {});
}
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useThumb = (videoId: string) => useSyncExternalStore(subscribe, () => urls.get(videoId));
