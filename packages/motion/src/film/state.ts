import type { Pair, Point } from "./art";
import type { MathFunction } from "./mathExpr";
import type { FilmItem } from "./parse";
import type { FilmGlyph } from "./tex";

export interface Raster {
  x: number;
  y: number;
  w: number;
  h: number;
  normal: (ImageBitmap | HTMLCanvasElement)[];
  highlighted: (ImageBitmap | HTMLCanvasElement)[];
}
interface NamedNode {
  children: ArtNode[];
  name: string;
  pivot: Pair;
  transform?: DOMMatrix;
}
export type ArtNode =
  | { b: Raster; children?: never; name?: never }
  | (NamedNode & { b?: never });
export interface PreparedGlyph extends FilmGlyph {
  path: Path2D;
  /** The chalk picture, in the path's own units; absent for fraction bars. */
  raster?: Raster;
  bounds: [number, number, number, number];
}
export interface Target {
  (time: number): Point;
  live?: boolean;
}
export interface FilmEvent {
  verb: string;
  at: number;
  part: string;
  args: string[];
  target?: Target;
  morph?: LiveItem;
}
export interface PartPose {
  on: boolean;
  progress: number;
  was?: boolean;
  at?: number;
}
export interface ItemPose {
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  opacity: number;
  reveal: number;
  parts: Record<string, PartPose>;
  lighting?: Record<string, PartPose>;
  mood: string;
  look: FilmEvent | null;
  moodAt: number;
}
export interface Camera {
  x: number;
  y: number;
  z: number;
}
export interface Effect {
  at: number;
  item: LiveItem;
  kind: "puff" | "burst";
}
export interface FilmTiming {
  says: string[];
  t: number[][];
  segs: Pair[];
}

// References and draw resources are assigned by setup before an item joins a layer.
export interface LiveItem extends Required<Omit<FilmItem, "kind" | "a" | "b">> {
  kind: FilmItem["kind"] | "none";
  a: number;
  b: number;
  refA: string;
  refB: string;
  index: number;
  events: FilmEvent[];
  firstShownAt?: number;
  backdrop?: boolean;
  parts: Record<string, true>;
  artTree: { children: ArtNode[] };
  glyphs: PreparedGlyph[];
  axes?: LiveItem;
  plot?: LiveItem;
  firstDot?: LiveItem;
  secondDot?: LiveItem;
  evaluate?: MathFunction;
  path?: Path2D;
  raster: Raster;
}
export type Layers = Record<
  "base" | "art" | "math" | "dots" | "over" | "label",
  LiveItem[]
>;

export interface EquationFrame {
  glyphs: PreparedGlyph[];
  x: number;
  y: number;
  size: number;
}
