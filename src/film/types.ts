import type { FilmTex, FilmTiming } from "@motion/film";
import type { Beat } from "../gen/script";
import type { Drawing } from "../gen/film";

/** Everything needed to redraw one chalk film scene without a model: cue sheet, art sheet, word times, equation outlines. */
export type FilmScene = {
  /** PLACE and STEPS text for `parseFilm`. */
  sheet: string;
  /** Sibling `<svg>` pieces for `parseFilmArt` (the mascot is added by the stage). */
  art: string;
  timing: FilmTiming;
  tex: FilmTex;
  /** A few words for the list of sections. Missing in older videos. */
  title?: string;
  /** The storyboard it was made from, so developer mode can make the scene again. Missing in older videos. */
  plan?: { beats: Beat[]; drawings: Drawing[] };
};
