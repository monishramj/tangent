import { prefersReducedMotion } from "../reducedMotion";
import {
  appendFilmArt,
  SVG_NS,
  validColour,
  validPath,
  type FilmArt,
} from "./art";
import { activeMorph, auditFilm, boundsAt, hold, type Bounds } from "./audit";
import { ACCENT, afterFrame, createBaker, emptyRaster, type Pace } from "./bake";
import { createDraw, FONT, SMALL_WORDS } from "./draw";
import { fillNumbers } from "./math";
import { mathFn } from "./mathExpr";
import type { Film, FilmItem } from "./parse";
import { createPose } from "./pose";
import type {
  Camera,
  FilmTiming,
  ItemPose,
  Layers,
  LiveItem,
  Raster,
  PreparedGlyph,
} from "./state";
import { prepareFilmTex, type FilmEquation, type FilmTex } from "./tex";

export { ACCENT, type Pace } from "./bake";
export { default as MASCOT_ART } from "./mascot.svg.txt?raw";
export { parseFilm, type Film, type FilmItem, type FilmStep } from "./parse";
export { parseFilmArt, type FilmArt } from "./art";
export { mathFn, type MathFunction } from "./mathExpr";
export { cueAt } from "./pose";
export { prepareFilmTex, type FilmEquation, type FilmTex } from "./tex";
export type { Camera, FilmTiming, ItemPose } from "./state";

export interface FilmMountOptions {
  reducedMotion?: boolean;
  /** Lay out and time the film for `problems` and `audit()` only: nothing is rasterised, so `draw` shows no artwork. */
  measureOnly?: boolean;
  /** A fixed-quality stage rejects incomplete bakes, so it can try the next lower width. */
  strictRasters?: boolean;
  /** Chalk roughness of the drawings; 1 = the house look. */
  chalk?: number;
  /** Chalk roughness of words, numbers and equations; 0 = plain letters. */
  letterChalk?: number;
  /** Chalk pictures shown per second; 0 = still. */
  shimmer?: number;
  /** The one colour that marks what to watch. */
  accent?: string;
  /** For a film on screen: what is seen at `at` is drawn first (`usable`), the rest follows at this pace. */
  live?: { pace: () => Pace; at: () => number };
}
export type VisibleFilmItem = { id: string; type: string; state?: string; box: Bounds };

export interface MountedFilm {
  /** Every picture is there. */
  ready: Promise<void>;
  /** The frame that is asked for can be drawn. */
  usable: Promise<void>;
  /** Something moves at this time; otherwise there is only the slow drift of the camera. */
  moving(time: number): boolean;
  draw(time: number): void;
  destroy(): void;
  audit(step?: number): string[];
  problems: readonly string[];
  pose(id: string, time: number): ItemPose | undefined;
  cameraAt(time: number): Camera;
  visible(time: number): VisibleFilmItem[];
}

function runtimeItem(item: FilmItem, index: number): LiveItem {
  const initial = {
    ...item,
    w: item.w ?? 0,
    h: item.h ?? 0,
    col: item.col ?? "",
    d: item.d ?? "",
    piece: item.piece ?? "",
    size: item.size ?? 0,
    text: item.text ?? "",
    tex: item.tex ?? "",
    ax: item.ax ?? "",
    on: item.on ?? "",
    v: item.v ?? 0,
    a: typeof item.a === "number" ? item.a : 0,
    b: typeof item.b === "number" ? item.b : 0,
    refA: typeof item.a === "string" ? item.a : "",
    refB: typeof item.b === "string" ? item.b : "",
    x0: item.x0 ?? 0,
    x1: item.x1 ?? 0,
    y0: item.y0 ?? 0,
    y1: item.y1 ?? 0,
    fx: item.fx ?? "",
    wth: item.wth ?? "",
    ring: item.ring ?? false,
    len: item.len ?? 0,
    tx: item.tx ?? [],
    index,
    events: [],
    parts: Object.create(null),
    artTree: { children: [] },
    glyphs: [],
    raster: emptyRaster(),
  };
  return initial;
}

/** A little calmer than the drawings, so words stay easy to read. */
export const LETTER_CHALK = 0.65;

function prepareGlyphs(
  equation: FilmEquation,
  group: SVGGElement,
  item: LiveItem,
  bake?: (path: SVGPathElement, key: string, scale: number) => Raster,
): PreparedGlyph[] {
  const [viewX, viewY, width, height] = equation.vb;
  if (
    ![viewX, viewY, width, height].every(Number.isFinite) ||
    equation.g.length > 256
  )
    throw new Error("invalid glyph data");
  const measure = group.ownerDocument.createElementNS(SVG_NS, "path");
  group.append(measure);
  return equation.g.map((glyph) => {
    if (
      !validPath(glyph.d) ||
      glyph.m.length !== 6 ||
      !glyph.m.every(Number.isFinite)
    )
      throw new Error("invalid glyph outline");
    for (const name of glyph.ids) item.parts[name] = true;
    measure.setAttribute("d", glyph.d);
    const bounds = measure.getBBox();
    const [a, b, c, d, e, f] = glyph.m;
    const xOffset = e - viewX - width / 2;
    const yOffset = f - viewY - height / 2;
    const xs: number[] = [],
      ys: number[] = [];
    for (const x of [bounds.x, bounds.x + bounds.width]) {
      for (const y of [bounds.y, bounds.y + bounds.height]) {
        xs.push(a * x + c * y + xOffset);
        ys.push(b * x + d * y + yOffset);
      }
    }
    const scale = (Math.abs(a) * item.size) / 1000;
    const even = scale > 0 && bake && Math.abs(Math.abs(a) - Math.abs(d)) < 0.001 && !b && !c;
    return {
      ...glyph,
      path: new Path2D(glyph.d),
      ...(even ? { raster: bake(measure, glyph.d + "@" + scale.toFixed(4), scale) } : {}),
      m: [a, b, c, d, xOffset, yOffset],
      bounds: [
        Math.min(...xs),
        Math.min(...ys),
        Math.max(...xs),
        Math.max(...ys),
      ],
    };
  });
}

/** Mount once and seek or draw using seconds on the narration clock. */
export function mountFilm(
  canvas: HTMLCanvasElement,
  film: Film,
  art: FilmArt,
  timing: FilmTiming,
  tex?: FilmTex,
  options: FilmMountOptions = {},
): MountedFilm {
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Film needs a 2D canvas");
  const document = canvas.ownerDocument;
  const problems = film.unreadable.map((line) => "unreadable: " + line);
  const reducedMotion = options.reducedMotion ?? prefersReducedMotion();
  const items = film.items.slice(0, 192).map(runtimeItem);
  const by: Record<string, LiveItem> = Object.assign(
    Object.create(null),
    Object.fromEntries(items.map((item) => [item.id, item])),
  );
  const steps = film.steps.slice(0, 768);
  const maxZoom = Math.min(
    1.7,
    Math.max(
      1,
      ...steps
        .filter((step) => step.verb === "cam")
        .map(
          (step) =>
            Number(step.args.join(" ").replace(",", " ").split(/\s+/)[2]) || 1,
        ),
    ),
  );
  const baker = createBaker(
    document,
    (canvas.width / 1600) * maxZoom,
    problems,
    options.chalk,
    options.accent,
  );
  const end = Math.min(
    1800,
    Math.max(0, timing.segs[timing.segs.length - 1]?.[1] || 0),
  );
  const layers: Layers = {
    base: [],
    art: [],
    math: [],
    dots: [],
    over: [],
    label: [],
  };
  let motion: ReturnType<typeof createPose> | undefined;
  let renderer: ReturnType<typeof createDraw> | undefined;
  let destroyed = false;
  const lit = new Set(
    steps
      .filter((step) => step.verb === "light")
      .flatMap((step) => step.args.map((target) => target.split(".")[0])),
  );

  function addShape<T extends "path" | "rect" | "circle">(
    group: SVGGElement,
    tag: T,
    attributes: Record<string, number | string>,
  ) {
    const shape = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attributes))
      shape.setAttribute(name, String(value));
    group.append(shape);
    return shape;
  }

  function need(id: string, kind: LiveItem["kind"]): LiveItem {
    const target = by[id];
    if (target?.kind !== kind) throw new Error("no " + kind + " " + id);
    return target;
  }

  // Words are made of one chalk picture per letter and size, so live numbers can change every frame.
  const chars: Record<string, Raster> = Object.create(null);
  const litWords = items.some((item) => item.kind !== "piece" && lit.has(item.id));
  // Small letters get less of it, or they stop being readable.
  const letterChalk = (size: number) =>
    (options.letterChalk ?? LETTER_CHALK) * Math.min(1, size / 56);
  function bakeWords(group: SVGGElement, text: string, size: number): void {
    if (options.letterChalk === 0) return;
    for (const char of new Set(text.replace(/\s/g, ""))) {
      const element = document.createElementNS(SVG_NS, "text");
      for (const [name, value] of Object.entries({
        fill: "#F5F5F4",
        "font-family": FONT,
        "font-weight": 700,
        "font-size": size,
      }))
        element.setAttribute(name, String(value));
      element.textContent = char;
      group.append(element);
      chars[char + size] = baker.bake("char" + char + size, [element], 1, false, litWords, letterChalk(size));
    }
  }

  function setUp(item: LiveItem, outlines: FilmTex): void {
    const group = document.createElementNS(SVG_NS, "g");
    baker.measuringSvg.append(group);
    baker.forItem(item);
    const highlight = lit.has(item.id);
    const suffix = highlight ? "+" : "";
    try {
      switch (item.kind) {
        case "piece": {
          const piece = Object.prototype.hasOwnProperty.call(art, item.piece)
            ? art[item.piece]
            : undefined;
          if (!piece) throw new Error("unknown piece " + item.piece);
          item.w = piece.w;
          item.h = piece.h;
          item.backdrop = piece.w >= 700;
          appendFilmArt(
            group,
            piece.html,
          );
          item.artTree = baker.tree(
            group,
            item.piece + "@" + item.s + suffix,
            item.s,
            item.backdrop,
            highlight,
            item.parts,
          );
          layers[
            item.backdrop ? "base" : item.piece === "mascot" ? "over" : "art"
          ].push(item);
          break;
        }
        case "bar": {
          if (!validColour(item.col)) throw new Error("invalid bar colour");
          const rect = addShape(group, "rect", {
            x: -item.w / 2,
            y: -item.h,
            width: item.w,
            height: item.h,
            rx: 10,
            fill: item.col,
          });
          item.raster = baker.bake(
            "bar" + [item.w, item.h, item.col] + suffix,
            [rect],
            1,
            false,
            highlight,
          );
          layers.art.push(item);
          break;
        }
        case "line": {
          if (!validPath(item.d) || !validColour(item.col))
            throw new Error("invalid line geometry or colour");
          const path = addShape(group, "path", {
            d: item.d,
            fill: "none",
            stroke: item.col,
            "stroke-width": 8,
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
          });
          item.len = path.getTotalLength();
          item.path = new Path2D(item.d);
          item.raster = baker.bake(
            "line" + item.d + item.col + suffix,
            [path],
            1,
            false,
            highlight,
          );
          layers.label.push(item);
          break;
        }
        case "math": {
          const equation = outlines[item.tex];
          if (!equation) throw new Error("LaTeX not prepared");
          if ("error" in equation) throw new Error(equation.error);
          item.glyphs = prepareGlyphs(equation, group, item, options.letterChalk === 0 ? undefined : (path, key, scale) => {
            const copy = path.cloneNode() as SVGPathElement;
            copy.setAttribute("fill", "#F5F5F4");
            group.append(copy);
            return baker.bake("glyph" + key, [copy], scale, false, litWords, 0.8 * letterChalk(item.size)); // equations have thinner strokes than labels
          });
          item.w = (equation.vb[2] / 1000) * item.size;
          item.h = (equation.vb[3] / 1000) * item.size;
          layers.label.push(item);
          break;
        }
        case "label":
        case "num":
          bakeWords(
            group,
            item.kind === "num"
              ? item.text.replace(/\{[^}]*\}/g, "0123456789.-−?")
              : item.text,
            item.size,
          );
          layers.label.push(item);
          break;
        case "axes":
          layers.base.push(item);
          break;
        case "mark":
          item.axes = need(item.ax, "axes");
          bakeWords(group, item.text, SMALL_WORDS);
          layers.label.push(item);
          break;
        case "plot":
          item.axes = need(item.ax, "axes");
          item.evaluate = mathFn(item.fx);
          layers.math.push(item);
          break;
        case "dot": {
          item.plot = need(item.on, "plot");
          const circle = addShape(
            group,
            "circle",
            item.ring
              ? { r: 17, fill: "#0F1011", stroke: "#F5F5F4", "stroke-width": 9 }
              : { r: 20, fill: "#F5F5F4" },
          );
          item.raster = baker.bake("dot" + item.ring, [circle], 1, false, true);
          layers.dots.push(item);
          break;
        }
        case "area":
          item.plot = need(item.on, "plot");
          layers.base.push(item);
          break;
        case "through":
        case "tangent":
        case "drop":
        case "step":
          item.firstDot = need(item.refA, "dot");
          item.secondDot = need(item.refB || item.refA, "dot");
          if (item.kind === "step") {
            item.parts.run = item.parts.rise = true;
            bakeWords(group, item.tx.join(""), SMALL_WORDS);
          }
          layers.math.push(item);
          break;
      }
    } catch (error) {
      problems.push(
        (error instanceof Error ? error.message : String(error)) +
          ": " +
          item.kind +
          " " +
          item.id,
      );
      item.kind = "none";
    } finally {
      group.remove();
    }
  }

  let nowUsable!: () => void;
  const drawn = new Promise<void>((resolve) => { nowUsable = resolve; });
  const ready = (async () => {
    try {
      const outlines =
        tex ??
        (await prepareFilmTex(
          items.filter((item) => item.kind === "math").map((item) => item.tex),
        ));
      if (destroyed) return;
      // Prepare dependencies before their users. Keep paint order from the sheet.
      const dependencies: Record<string, number> = {
        mark: 1,
        plot: 1,
        dot: 2,
        area: 2,
        through: 3,
        tangent: 3,
        step: 3,
        drop: 3,
      };
      for (const item of [...items].sort(
        (a, b) => (dependencies[a.kind] ?? 0) - (dependencies[b.kind] ?? 0),
      )) {
        if (options.live?.pace() === "gentle") await afterFrame();
        if (destroyed) return;
        setUp(item, outlines);
      }
      const rasterLimit = options.strictRasters && problems.find(p => p.startsWith("chalk raster limit:"));
      if (rasterLimit) throw new Error(rasterLimit);
      for (const layer of Object.values(layers))
        layer.sort((a, b) => a.index - b.index);
      motion = createPose(
        { ...film, steps },
        items,
        art,
        timing,
        by,
        problems,
        reducedMotion,
      );
      hold(items, motion.cam, motion.pose, end);
      renderer = createDraw(
        canvas,
        context,
        layers,
        by,
        chars,
        motion.pose,
        motion.camAt,
        motion.fx,
        reducedMotion ? 0 : (options.shimmer ?? 4),
        options.accent ?? ACCENT,
      );
      if (!options.measureOnly) await baker.finish(options.live && { ...options.live, missing: renderer.missing, probe: renderer.probe }, () => {
        if (!options.strictRasters || !problems.some(p => p.startsWith("could not draw "))) nowUsable();
      });
      if (options.strictRasters && problems.some(p => p.startsWith("could not draw "))) {
        throw new Error("A film image could not be drawn at this size.");
      }
    } finally {
      baker.measuringSvg.remove();
    }
  })();

  const usable = Promise.race([drawn, ready]);
  usable.catch(() => {}); // whoever waits for `ready` hears about it

  return {
    ready,
    usable,
    moving(time) {
      if (!motion) return false;
      const since = (at: number, lasts: number) => time >= at && time - at < lasts;
      return motion.cam.some((cue) => since(cue.at, 1.25)) || items.some((item) =>
        item.events.some((event) => since(event.at, event.verb === "slide" || event.verb === "move" ? 4 : 1.6)));
    },
    problems,
    draw(time) {
      if (!destroyed && Number.isFinite(time))
        renderer?.draw(Math.min(1800, Math.max(0, time)));
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      renderer?.destroy();
      renderer = undefined;
      motion = undefined;
      baker.destroy();
    },
    audit(step) {
      return motion
        ? auditFilm(items, motion.pose, motion.camAt, end, step)
        : [];
    },
    pose(id, time) {
      return by[id] && motion?.pose(by[id], time);
    },
    visible(time) {
      if (!motion || !Number.isFinite(time)) return [];
      const { pose, camAt } = motion;
      const camera = camAt(time);
      return items.flatMap((item) => {
        if (item.kind === "none" || !item.events.length) return [];
        const frame = pose(item, time);
        if (frame.opacity <= 0.05) return [];
        const box = boundsAt(item, frame, camera, time);
        if (!box.every(Number.isFinite) || box[2] <= 0 || box[0] >= 1600 || box[3] <= 0 || box[1] >= 900) return [];
        const current = activeMorph(item, time);
        const detail = item.kind === "num" ? fillNumbers(item.text, time, by)
          : current.text || current.tex || current.piece || current.fx
            || (item.plot && activeMorph(item.plot, time).fx);
        const lit = Object.values(frame.lighting ?? {}).some(light =>
          (light.on ? light.progress : light.was ? 1 - light.progress : 0) > 0.05);
        const state = [detail, lit && "lit"].filter(Boolean).join(", ");
        return [{ id: item.id, type: item.kind === "num" ? "live number" : item.kind, ...(state ? { state } : {}), box }];
      });
    },
    cameraAt(time) {
      return motion?.camAt(time) ?? { x: 800, y: 450, z: 1 };
    },
  };
}
