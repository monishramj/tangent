import type { FilmTex, FilmTiming } from "@motion/film";

/** Everything needed to redraw one chalk film scene without a model: cue sheet, art sheet, word times, equation outlines. */
export type FilmScene = {
  /** PLACE and STEPS text for `parseFilm`. */
  sheet: string;
  /** Sibling `<svg>` pieces for `parseFilmArt` (the mascot is added by the stage). */
  art: string;
  timing: FilmTiming;
  tex: FilmTex;
};
