import { MASCOT_ART, mountFilm, parseFilm, parseFilmArt } from "@motion/film";
import type { FilmScene } from "./types";

/** What generation needs to know about a scene it has just written; replaced by a stub in tests. */
export type FilmTools = {
  /** Unreadable lines, unknown names, cues never spoken, overlaps and cut-off labels. Empty = clean. */
  inspect(film: FilmScene): Promise<string[]>;
  /** Contact sheet as base64 PNG: two moments per beat, each with its time above it. */
  frames(film: FilmScene): Promise<string | null>;
};

/** Stretches of more than 2 s with nothing on screen, which the geometry audit cannot see. */
export function emptySpells(shown: (time: number) => boolean, segs: [number, number][]): string[] {
  const start = segs[0]?.[0] ?? 0, end = segs[segs.length - 1]?.[1] ?? 0, notes: string[] = [];
  let since: number | undefined;
  for (let t = start; t <= end + 0.25; t += 0.25) {
    if (t <= end && !shown(t)) since ??= t;
    else if (since !== undefined) {
      if (t - since > 2) notes.push(`the screen is empty from ${since.toFixed(1)} to ${t.toFixed(1)} s (beat ${segs.findIndex(([, b]) => b > since!) + 1}): show something there`);
      since = undefined;
    }
  }
  return notes;
}

const mount = (film: FilmScene, width: number, measureOnly: boolean) => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.round(width * 9 / 16);
  return { canvas, mounted: mountFilm(canvas, parseFilm(film.sheet), parseFilmArt(film.art + MASCOT_ART), film.timing, film.tex, { measureOnly }) };
};

export const filmTools: FilmTools = {
  async inspect(film) {
    const { mounted } = mount(film, 640, true);
    try {
      await mounted.ready;
      return [...mounted.problems, ...emptySpells(t => mounted.visible(t).length > 0, film.timing.segs), ...mounted.audit()];
    } finally { mounted.destroy(); }
  },
  async frames(film) {
    const W = 560, H = 315, GAP = 24, COLS = 3;
    const { canvas, mounted } = mount(film, W, false);
    try {
      await mounted.ready;
      const times = film.timing.segs.flatMap(([a, b]) => [a + (b - a) * 0.6, b + 0.6]);
      const sheet = document.createElement("canvas");
      sheet.width = COLS * W;
      sheet.height = Math.ceil(times.length / COLS) * (H + GAP);
      const ctx = sheet.getContext("2d");
      if (!ctx) return null;
      ctx.fillStyle = "#333";
      ctx.fillRect(0, 0, sheet.width, sheet.height);
      ctx.font = "16px system-ui";
      times.forEach((time, i) => {
        const x = i % COLS * W, y = Math.floor(i / COLS) * (H + GAP);
        mounted.draw(time);
        ctx.fillStyle = "#fff";
        ctx.fillText(`${time.toFixed(1)} s`, x + 6, y + 17);
        ctx.drawImage(canvas, x, y + GAP, W - 6, H);
      });
      const url = sheet.toDataURL("image/png");
      return url.startsWith("data:image/png;base64,") ? url.slice(22) : null;
    } finally { mounted.destroy(); }
  },
};
