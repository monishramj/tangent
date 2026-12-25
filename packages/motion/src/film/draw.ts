import type { Pair } from "./art";
import { edgeFade, FADE_STEPS } from "./audit";
import {
  BACKGROUND as BG,
  painted,
  CHALK_PAD as PAD,
  CHALK_VARIANTS as VAR,
} from "./bake";
import { clamp as cl, ease as E, lerp, type Matrix } from "./geometry";
import {
  screenX,
  screenY,
  dotAt,
  dotValue,
  functionAt,
  fillNumbers,
  slope,
} from "./math";
import { act, drawMascot } from "./mascot";
import type {
  ArtNode,
  Camera,
  Effect,
  EquationFrame,
  FilmEvent,
  ItemPose,
  Layers,
  LiveItem,
  PreparedGlyph,
  Raster,
} from "./state";

export const FONT = "'SF Pro Rounded',ui-rounded,Nunito,system-ui,sans-serif";
/** Size of axis ticks and slope-step captions. */
export const SMALL_WORDS = 38;

export function createDraw(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  layers: Layers,
  by: Record<string, LiveItem>,
  chars: Record<string, Raster>,
  pose: (drawItem: LiveItem, time: number) => ItemPose,
  camAt: (time: number) => Camera,
  effects: Effect[],
  shimmer: number,
  accent: string,
) {
  let variant = 0;
  const missing = new Set<Raster>();
  /** The chalk variant of this moment; the first one stands in for those still to be made. */
  const picture = (raster: Raster): Raster["normal"][number] | undefined => {
    if (!raster.normal[0]) missing.add(raster);
    return raster.normal[variant] ?? raster.normal[0];
  };
  const drawRaster = (raster: Raster, highlight: number) => {
    const alpha = ctx.globalAlpha,
      image = picture(raster),
      lit = raster.highlighted[variant] ?? raster.highlighted[0];
    if (image)
      ctx.drawImage(
        image,
        raster.x,
        raster.y,
        raster.w,
        raster.h,
      );
    if (highlight > 0 && lit) {
      ctx.globalAlpha = alpha * highlight;
      ctx.drawImage(
        lit,
        raster.x,
        raster.y,
        raster.w,
        raster.h,
      );
      ctx.globalAlpha = alpha;
    }
  };
  const rad = (d: number) => (d * Math.PI) / 180,
    maskCanvas = canvas.ownerDocument.createElement("canvas");
  const lightAmount = (state: ItemPose, name: string, fallback: number) => {
    const transition = state.lighting?.[name];
    return transition
      ? lerp(+(transition.was ?? false), +transition.on, transition.progress)
      : fallback;
  };
  function drawNode(
    branch: { children: ArtNode[] },
    state: ItemPose,
    highlight: number,
    only?: string | null,
    skip?: string | null,
  ) {
    for (const child of branch.children) {
      if (child.b) {
        if (!only) drawRaster(child.b, highlight);
        continue;
      }
      if (child.name === skip || (only && child.name !== only)) continue;
      const transition = state.parts[child.name],
        hidden = /^glow/.test(child.name),
        opacity = transition
          ? lerp(
              transition.was == null
                ? hidden
                  ? 0
                  : 1
                : +(transition.was ?? false),
              +transition.on,
              transition.progress,
            )
          : hidden
            ? 0
            : 1;
      if (opacity <= 0.001) continue;
      const alpha = ctx.globalAlpha;
      ctx.save();
      ctx.globalAlpha = alpha * opacity;
      if (child.transform)
        ctx.transform(
          child.transform.a,
          child.transform.b,
          child.transform.c,
          child.transform.d,
          child.transform.e,
          child.transform.f,
        );
      drawNode(
        child,
        state,
        lightAmount(state, child.name, highlight),
      );
      ctx.restore();
    }
  }
  /** The mascot at this moment; his shapes are plain outlines, roughened here like chalk. */
  function drawMascotAt(item: LiveItem, state: ItemPose, time: number, highlight: number) {
    const before = item.events.filter((event) => event.at <= time),
      last = (verb: string) => before.filter((event) => event.verb === verb).pop(),
      slide = last("slide"),
      put = last("put"),
      total = (+(slide?.args[1] ?? 0) || 0) / item.s,
      lasts = Math.max(0.8, Math.abs(total * item.s) / 420);
    let look;
    if (state.look?.target) {
      const target = state.look.target(time),
        x = target.x - state.x,
        y = target.y - (state.y - 142 * item.s),
        far = Math.hypot(x, y) || 1;
      look = { x: x / far, y: y / far, k: E.out(cl((time - state.look.at) / 0.3)) };
    }
    const { pose: body, flip } = act({
      time,
      seed: item.index * 1.3,
      moods: before.filter((event) => event.verb === "mood").map((event) => ({ name: event.args[1], at: event.at })),
      ...(slide && total ? { walk: { at: slide.at, lasts, total, far: total * cl((time - slide.at) / lasts) } } : {}),
      ...(put ? { leap: { at: put.at, lasts: 0.55 } } : {}),
      look,
    });
    if (flip) ctx.transform(-1, 0, 0, 1, 150, 0);
    const alpha = ctx.globalAlpha,
      // Fading: drawn whole on a layer first, or his limbs would show through his body.
      layer = alpha < 0.995 ? layerFor(ctx.getTransform()) : null,
      on = layer ?? ctx,
      colours = { white: tone("#F5F5F4", highlight), grey: tone("#C9C9C7", highlight), ink: BG, gap: BG };
    drawMascot(body).forEach((shape, i) => {
      on.fillStyle = colours[shape.tone];
      rough(on, shape.points, shape.tone === "ink" ? 0.55 : shape.tone === "gap" ? 0 : 1.7, i * 17);
      on.fill();
    });
    if (layer) {
      ctx.setTransform(1, 0, 0, 1, 0, 0); // drawItem restores it
      ctx.drawImage(layer.canvas, 0, 0);
    }
    ctx.globalAlpha = alpha;
  }
  function layerFor(transform: DOMMatrix) {
    maskCanvas.width = canvas.width;
    maskCanvas.height = canvas.height;
    const layer = maskCanvas.getContext("2d");
    layer?.setTransform(transform);
    return layer;
  }
  /** A closed outline as a path whose edge wavers like the baked chalk drawings. */
  function rough(ctx: CanvasRenderingContext2D, points: Pair[], amount: number, seed: number) {
    ctx.beginPath();
    let count = 0;
    points.forEach((from, i) => {
      const to = points[(i + 1) % points.length],
        length = Math.hypot(to[0] - from[0], to[1] - from[1]),
        parts = amount ? Math.max(1, Math.round(length / 2.6)) : 1;
      for (let part = 0; part < parts; part++) {
        const push = hash(count, variant + seed) * amount,
          x = lerp(from[0], to[0], part / parts) - ((to[1] - from[1]) / (length || 1)) * push,
          y = lerp(from[1], to[1], part / parts) + ((to[0] - from[0]) / (length || 1)) * push;
        count++ ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
    });
    ctx.closePath();
  }
  const hash = (i: number, v: number) => {
    const q = Math.sin(i * 127.1 + v * 311.7) * 43758.5453;
    return q - Math.floor(q) - 0.5;
  };
  // a chalk stroke as plain geometry: straight where the maths is straight, rough only at its edges
  function chalk(points: Pair[], width: number, colour: string, seed = 0) {
    if (
      points.length < 2 ||
      points.some((point) => point.some((coord) => !Number.isFinite(coord)))
    )
      return;
    const samples = [points[0]];
    let rest = 0;
    for (let i = 1; i < points.length; i++) {
      const [before, after] = [points[i - 1], points[i]],
        length = Math.hypot(after[0] - before[0], after[1] - before[1]);
      if (!Number.isFinite(length)) return;
      const spacing = Math.max(5, length / 1200);
      let distance = spacing - rest;
      for (; distance <= length; distance += spacing)
        samples.push([
          lerp(before[0], after[0], distance / length),
          lerp(before[1], after[1], distance / length),
        ]);
      rest = length - (distance - spacing);
    }
    samples.push(points[points.length - 1]);
    if (samples.length < 2) return;
    const left: Pair[] = [],
      right: Pair[] = [];
    samples.forEach((sample, i) => {
      const before = samples[Math.max(0, i - 1)],
        after = samples[Math.min(samples.length - 1, i + 1)],
        length = Math.hypot(after[0] - before[0], after[1] - before[1]) || 1,
        nx = -(after[1] - before[1]) / length,
        ny = (after[0] - before[0]) / length,
        leftWidth = width / 2 + hash(i, variant + seed) * width * 0.38,
        rightWidth =
          width / 2 + hash(i + 0.5, variant + seed + 9) * width * 0.38;
      left.push([sample[0] + nx * leftWidth, sample[1] + ny * leftWidth]);
      right.push([sample[0] - nx * rightWidth, sample[1] - ny * rightWidth]);
    });
    ctx.fillStyle = colour;
    ctx.beginPath();
    [...left, ...right.reverse()].forEach((sample, i) =>
      i ? ctx.lineTo(...sample) : ctx.moveTo(...sample),
    );
    ctx.closePath();
    ctx.fill();
    for (const cap of [samples[0], samples[samples.length - 1]]) {
      ctx.beginPath();
      ctx.arc(cap[0], cap[1], width * 0.46, 0, 7);
      ctx.fill();
    }
  }
  const tone = (c: string, k: number) => (k > 0 ? hexmix(painted(c), accent, k) : painted(c)),
    hexmix = (a: string, b: string, p: number) =>
      "#" +
      [1, 3, 5]
        .map((i) =>
          Math.round(
            lerp(parseInt(a.substr(i, 2), 16), parseInt(b.substr(i, 2), 16), p),
          )
            .toString(16)
            .padStart(2, "0"),
        )
        .join("");
  // Where each letter starts and how far the baseline sits under the middle; measured once per text.
  const layouts = new Map<string, { at: number[]; width: number; drop: number }>();
  function layout(text: string, size: number) {
    const key = size + text;
    let found = layouts.get(key);
    if (!found) {
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const middle = ctx.measureText("H").actualBoundingBoxAscent;
      ctx.textBaseline = "alphabetic";
      const letters = Array.from(text);
      found = {
        at: letters.map((letter, i) => ctx.measureText(letters.slice(0, i + 1).join("")).width - ctx.measureText(letter).width),
        width: ctx.measureText(text).width,
        drop: ctx.measureText("H").actualBoundingBoxAscent - middle,
      };
      if (layouts.size > 400) layouts.clear();
      layouts.set(key, found);
    }
    return found;
  }
  function words(
    text: string,
    x: number,
    y: number,
    size: number,
    highlight: number,
    alignment: CanvasTextAlign = "center",
  ) {
    ctx.font = `700 ${size}px ${FONT}`;
    const letters = Array.from(text),
      ready = letters.filter((letter) => letter.trim() && !(chars[letter + size] && picture(chars[letter + size]))).length === 0,
      { at, width, drop } = ready ? layout(text, size) : { at: [], width: 0, drop: 0 };
    ctx.textAlign = alignment;
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.strokeStyle = BG;
    ctx.lineWidth = 12;
    ctx.strokeText(text, x, y);
    if (!ready) {
      ctx.fillStyle = tone("#F5F5F4", highlight);
      ctx.fillText(text, x, y);
      return;
    }
    const still = variant;
    ctx.translate(alignment === "center" ? x - width / 2 : x, y + drop);
    letters.forEach((letter, i) => {
      if (!letter.trim()) return;
      variant = (still + i) % VAR; // so two of the same letter do not look stamped
      ctx.translate(at[i], 0);
      drawRaster(chars[letter + size], highlight);
      ctx.translate(-at[i], 0);
    });
    variant = still;
    ctx.translate(alignment === "center" ? width / 2 - x : -x, -y - drop);
  }
  function drawEquation(
    item: LiveItem,
    state: ItemPose,
    time: number,
    highlight: number,
  ) {
    let current: EquationFrame = {
        glyphs: item.glyphs,
        x: item.x,
        y: item.y,
        size: item.size,
      },
      morph: {
        a: EquationFrame;
        b: EquationFrame;
        p: number;
        e: FilmEvent;
      } | null = null;
    for (const event of item.events)
      if (event.morph && event.at <= time) {
        const next = {
          glyphs: event.morph.glyphs,
          x: event.morph.x,
          y: event.morph.y,
          size: event.morph.size,
        };
        morph = {
          a: current,
          b: next,
          p: cl((time - event.at) / 1.1),
          e: event,
        };
        current = next;
      }
    const firstAppearance = item.events.find((event) =>
        ["show", "put"].includes(event.verb),
      ),
      age = firstAppearance ? time - firstAppearance.at : 9,
      strikes = item.events.filter(
        (event) => event.verb === "strike" && event.at <= time,
      );
    const put = (
      g: PreparedGlyph,
      m: Matrix,
      x: number,
      y: number,
      z: number,
      a: number,
      w: number,
    ) => {
      let k = highlight;
      for (const n of g.ids) k = lightAmount(state, n, k);
      for (const n of g.ids) {
        const q = state.parts[n];
        if (q)
          a *= lerp(q.was == null ? 1 : +(q.was ?? false), +q.on, q.progress);
      }
      if (a <= 0.002) return;
      ctx.save();
      ctx.globalAlpha = cl(state.opacity) * a;
      ctx.translate(state.x - item.x + x, state.y - item.y + y);
      ctx.scale((z * state.scaleX) / 1000, (z * state.scaleY) / 1000);
      ctx.transform(...m);
      const c = tone("#F5F5F4", k);
      if (w < 1) {
        const sc = Math.abs(m[0]) || 1;
        ctx.strokeStyle = c;
        ctx.lineWidth = 28 / (g.c === "bar" ? 1e9 : sc);
        ctx.setLineDash([w * 5200, 9e4]);
        if (g.c !== "bar") ctx.stroke(g.path);
        ctx.globalAlpha *= cl(w * 2 - 1);
        ctx.setLineDash([]);
      }
      if (g.raster && picture(g.raster)) drawRaster(g.raster, k);
      else if (g.c === "bar") {
        // A fraction bar is far wider than high, so it is drawn as a chalk stroke at its real size.
        ctx.restore();
        ctx.save();
        ctx.globalAlpha = cl(state.opacity) * a * (w < 1 ? cl(w * 2 - 1) : 1);
        ctx.translate(state.x - item.x + x, state.y - item.y + y);
        ctx.scale(state.scaleX, state.scaleY);
        const unit = z / 1000,
          middle = (m[5] + m[3] / 2) * unit;
        chalk([[m[4] * unit, middle], [(m[4] + m[0]) * unit, middle]], Math.max(4, Math.abs(m[3]) * unit), c, 5);
      } else {
        ctx.fillStyle = c;
        ctx.fill(g.path);
      }
      ctx.restore();
    };
    if (!morph || morph.p >= 1) {
      const n = current.glyphs.length;
      current.glyphs.forEach((g, i) =>
        put(
          g,
          g.m,
          current.x,
          current.y,
          current.size,
          1,
          morph ? 1 : cl((age - i * Math.min(0.06, 0.9 / n)) / 0.7),
        ),
      );
      for (const event of strikes) {
        if (morph && event.at < morph.e.at) continue;
        const markedGlyphs = current.glyphs.filter((g) =>
          g.ids.includes(event.part),
        );
        if (!markedGlyphs.length) continue;
        const bounds = [
            Math.min(...markedGlyphs.map((g) => g.bounds[0])),
            Math.min(...markedGlyphs.map((g) => g.bounds[1])),
            Math.max(...markedGlyphs.map((g) => g.bounds[2])),
            Math.max(...markedGlyphs.map((g) => g.bounds[3])),
          ].map((v) => (v * current.size) / 1000),
          p = E.io(cl((time - event.at) / 0.4)),
          start: Pair = [current.x + bounds[0] - 8, current.y + bounds[3] + 6],
          end: Pair = [current.x + bounds[2] + 8, current.y + bounds[1] - 6];
        if (p > 0.02)
          chalk(
            [start, [lerp(start[0], end[0], p), lerp(start[1], end[1], p)]],
            7,
            accent,
            3,
          );
      }
      return;
    }
    const { a: before, b: after, p: progress } = morph,
      used = new Set(),
      pair: number[] = [];
    const dead = (event: PreparedGlyph) =>
      strikes.some((q) => event.ids.includes(q.part) && q.at < morph!.e.at);
    for (const strict of [1, 0])
      before.glyphs.forEach((g, i) => {
        if (pair[i] != null || dead(g)) return;
        const j = after.glyphs.findIndex(
          (h, j) =>
            !used.has(j) &&
            h.c === g.c &&
            (strict ? g.ids.length && g.ids.some((n) => h.ids.includes(n)) : 1),
        );
        if (j >= 0) {
          pair[i] = j;
          used.add(j);
        }
      });
    const q = E.io(progress);
    before.glyphs.forEach((g, i) => {
      const j = pair[i];
      if (j == null)
        return put(
          g,
          g.m,
          before.x,
          before.y - 14 * q,
          before.size,
          1 - cl(progress * 2.4),
          1,
        );
      const h = after.glyphs[j];
      put(
        progress < 0.5 ? g : h,
        g.m.map((v, n) =>
          lerp(
            v * (n > 3 ? before.size / lerp(before.size, after.size, q) : 1),
            h.m[n] *
              (n > 3 ? after.size / lerp(before.size, after.size, q) : 1),
            q,
          ),
        ) as Matrix,
        lerp(before.x, after.x, q),
        lerp(before.y, after.y, q) - Math.sin(q * Math.PI) * 16,
        lerp(before.size, after.size, q),
        1,
        1,
      );
    });
    after.glyphs.forEach((h, j) => {
      if (!used.has(j))
        put(h, h.m, after.x, after.y, after.size, cl(progress * 2.4 - 1.4), 1);
    });
  }
  function drawMath(
    item: LiveItem,
    state: ItemPose,
    time: number,
    highlight: number,
  ) {
    const reveal = cl(state.reveal),
      colour = tone(item.col || "#F5F5F4", highlight);
    if (item.kind === "math") return drawEquation(item, state, time, highlight);
    if (item.kind === "num") {
      ctx.translate(state.x, state.y);
      ctx.scale(state.scaleX, state.scaleY);
      return words(
        fillNumbers(item.text, time, by),
        0,
        0,
        item.size,
        highlight,
      );
    }
    if (item.kind === "axes") {
      const output = screenY(item, cl(0, item.y0, item.y1)),
        input = screenX(item, cl(0, item.x0, item.x1)),
        length = item.x - item.w / 2,
        c = tone("#6F6F6D", highlight);
      chalk(
        [
          [length, output],
          [lerp(length, length + item.w, reveal), output],
        ],
        6,
        c,
      );
      if ((item.x0 <= 0 && item.x1 >= 0) || item.x0 > 0)
        chalk(
          [
            [input, item.y],
            [input, lerp(item.y, item.y - item.h, reveal)],
          ],
          6,
          c,
          2,
        );
      return;
    }
    if (item.kind === "mark") {
      const primary = item.axes!,
        input = screenX(primary, item.v),
        output = screenY(primary, cl(0, primary.y0, primary.y1));
      chalk(
        [
          [input, output - 11],
          [input, output + 11],
        ],
        6,
        tone("#6F6F6D", highlight),
      );
      return words(item.text, input, output + 42, SMALL_WORDS, highlight);
    }
    if (item.kind === "plot") {
      const primary = item.axes!,
        evaluate = functionAt(item, time);
      const way = item.b < item.a ? -1 : 1; // a curve may be drawn leftwards
      let rightEdge = lerp(item.a, item.b, reveal);
      if (item.wth && by[item.wth]?.kind === "dot") {
        const e0 = item.events.find((end) => end.verb === "show");
        let gradient = way * item.a;
        for (
          let halfLength = e0 ? e0.at : time;
          halfLength < time;
          halfLength += 0.1
        )
          gradient = Math.max(gradient, way * dotValue(by[item.wth], halfLength));
        rightEdge = way * Math.min(
          way * item.b,
          Math.max(gradient, way * dotValue(by[item.wth], time)),
        );
      }
      if (way * (rightEdge - item.a) <= 0) return;
      const points: Pair[] = [];
      for (let i = 0; i <= 110; i++) {
        const input = lerp(item.a, rightEdge, i / 110),
          output = evaluate(input);
        if (isFinite(output))
          points.push([screenX(primary, input), screenY(primary, output)]);
      }
      ctx.beginPath();
      ctx.rect(
        primary.x - primary.w / 2 - 10,
        primary.y - primary.h - 10,
        primary.w + 20,
        primary.h + 20,
      );
      ctx.clip();
      return points.length > 1 && chalk(points, 11, colour);
    }
    if (item.kind === "area") {
      const primary = item.plot!.axes!,
        evaluate = functionAt(item.plot!, time),
        rightEdge = lerp(item.a, item.b, reveal),
        y0 = screenY(primary, cl(0, primary.y0, primary.y1));
      ctx.beginPath();
      ctx.moveTo(screenX(primary, item.a), y0);
      for (let i = 0; i <= 80; i++) {
        const input = lerp(item.a, rightEdge, i / 80);
        ctx.lineTo(screenX(primary, input), screenY(primary, evaluate(input)));
      }
      ctx.lineTo(screenX(primary, rightEdge), y0);
      ctx.closePath();
      ctx.fillStyle = tone("#4A4A4D", highlight);
      ctx.globalAlpha *= 0.85;
      return ctx.fill();
    }
    if (item.kind === "dot") {
      const transition = dotAt(item, time);
      ctx.translate(transition.x, transition.y);
      ctx.scale(state.scaleX, state.scaleY);
      return drawRaster(item.raster, highlight);
    }
    const primary = dotAt(item.firstDot!, time),
      secondary = dotAt(item.secondDot!, time);
    if (item.kind === "through" || item.kind === "tangent") {
      const axes = item.firstDot!.plot!.axes!,
        gradient = slope(item, time),
        dx = axes.w / (axes.x1 - axes.x0),
        dy = (-gradient * axes.h) / (axes.y1 - axes.y0),
        length = Math.hypot(dx, dy),
        halfLength = (item.len / 2) * reveal,
        cx = (primary.x + secondary.x) / 2,
        cy = (primary.y + secondary.y) / 2;
      return chalk(
        [
          [cx - (dx / length) * halfLength, cy - (dy / length) * halfLength],
          [cx + (dx / length) * halfLength, cy + (dy / length) * halfLength],
        ],
        9,
        colour,
      );
    }
    if (item.kind === "drop") {
      const axes = item.firstDot!.plot!.axes!,
        y0 = screenY(axes, cl(0, axes.y0, axes.y1)),
        part = Math.min(
          800,
          Math.max(1, Math.round(Math.abs(y0 - primary.y) / 26)),
        );
      for (let i = 0; i < part * reveal; i++)
        chalk(
          [
            [primary.x, lerp(primary.y, y0, (i + 0.2) / part)],
            [primary.x, lerp(primary.y, y0, (i + 0.7) / part)],
          ],
          6,
          tone("#8B8983", highlight),
          i,
        );
      return;
    }
    if (item.kind === "step") {
      for (const [part, points, i] of [
        [
          "run",
          [
            [primary.x, primary.y],
            [secondary.x, primary.y],
          ],
          0,
        ],
        [
          "rise",
          [
            [secondary.x, primary.y],
            [secondary.x, secondary.y],
          ],
          1,
        ],
      ] as [string, [Pair, Pair], number][]) {
        const transition = state.parts[part];
        if (!transition || (!transition.on && transition.progress >= 1))
          continue;
        const progress = transition.on ? transition.progress : 1,
          opacity = transition.on ? 1 : 1 - transition.progress,
          partHighlight = lightAmount(state, part, highlight);
        ctx.save();
        ctx.globalAlpha *= opacity;
        const end: Pair = [
            lerp(points[0][0], points[1][0], progress),
            lerp(points[0][1], points[1][1], progress),
          ],
          len = Math.hypot(
            points[1][0] - points[0][0],
            points[1][1] - points[0][1],
          );
        if (len > 2)
          chalk([points[0], end], 9, tone("#C9C9C7", partHighlight), i);
        if (item.tx[i] && len > 70) {
          ctx.globalAlpha *= cl(progress * 2 - 1);
          i
            ? words(
                item.tx[1],
                secondary.x + 26,
                (primary.y + secondary.y) / 2,
                SMALL_WORDS,
                partHighlight,
                "left",
              )
            : words(
                item.tx[0],
                (primary.x + secondary.x) / 2,
                primary.y + 40,
                SMALL_WORDS,
                partHighlight,
              );
        }
        ctx.restore();
      }
    }
  }
  const MATHK = new Set([
    "math",
    "num",
    "axes",
    "mark",
    "plot",
    "area",
    "dot",
    "through",
    "tangent",
    "drop",
    "step",
  ]);
  function drawItem(item: LiveItem, time: number, front = false) {
    const state = pose(item, time);
    if (state.opacity > 0.001) state.opacity = cl(state.opacity) * edgeFade(item, state, nearby, time);
    if (state.opacity <= 0.001) return;
    variant =
      shimmer > 0
        ? Math.floor(time * shimmer + item.index * 0.37) % VAR
        : 0;
    ctx.save();
    ctx.globalAlpha = cl(state.opacity);
    const highlight = lightAmount(state, "*", 0);
    if (MATHK.has(item.kind)) {
      drawMath(item, state, time, highlight);
      ctx.restore();
      return;
    }
    if (item.kind === "line") {
      if (state.reveal >= 0.999) drawRaster(item.raster, highlight);
      else {
        const raster = item.raster,
          image = picture(raster);
        if (image) {
          maskCanvas.width = image.width;
          maskCanvas.height = image.height;
          const mask = maskCanvas.getContext("2d"),
            scale = image.width / raster.w;
          if (!mask) {
            ctx.restore();
            return;
          }
          mask.setTransform(
            scale,
            0,
            0,
            scale,
            -raster.x * scale,
            -raster.y * scale,
          );
          mask.lineWidth = 26;
          mask.lineCap = "round";
          mask.setLineDash([item.len * state.reveal, item.len * 2]);
          mask.stroke(item.path!);
          mask.setTransform(1, 0, 0, 1, 0, 0);
          mask.globalCompositeOperation = "source-in";
          mask.drawImage(image, 0, 0);
          ctx.drawImage(maskCanvas, raster.x, raster.y, raster.w, raster.h);
        }
      }
      ctx.restore();
      return;
    }
    if (item.kind === "bar") {
      const raster = item.raster,
        reveal = Math.max(0, state.reveal);
      ctx.translate(state.x, state.y);
      if (reveal >= 1) {
        ctx.scale(1, reveal);
        drawRaster(raster, highlight);
      } else
        for (const [image, alpha] of [
          [picture(raster), 1],
          [raster.highlighted[variant] ?? raster.highlighted[0], highlight],
        ] as const) {
          if (!image || alpha <= 0) continue;
          ctx.globalAlpha = cl(state.opacity) * alpha;
          const height = PAD + item.h * reveal,
            scale = image.height / raster.h;
          if (height > 1)
            ctx.drawImage(
              image,
              0,
              0,
              image.width,
              height * scale,
              raster.x,
              -height + PAD * 0,
              raster.w,
              height,
            );
        }
      ctx.restore();
      return;
    }
    if (item.kind === "label") {
      ctx.translate(state.x, state.y);
      ctx.scale(state.scaleX, state.scaleY);
      words(item.text, 0, 0, item.size, highlight);
      ctx.restore();
      return;
    }
    const isMascot = item.piece === "mascot",
      scaleX = state.scaleX * item.s,
      scaleY = state.scaleY * item.s;
    ctx.translate(state.x, state.y);
    if (state.rotation) {
      const h = (item.h * item.s) / 2;
      ctx.translate(0, -h);
      ctx.rotate(rad(state.rotation));
      ctx.translate(0, h);
    }
    ctx.scale(scaleX, scaleY);
    ctx.translate(-item.w / 2, -item.h);
    if (item.backdrop)
      drawNode(
        item.artTree,
        state,
        highlight,
        front ? "front" : null,
        front ? null : "front",
      );
    else
      drawNode(
        item.artTree,
        state,
        highlight,
        null,
        isMascot && (state.rotation !== 0 || state.scaleY !== state.scaleX)
          ? "ground"
          : null,
      );
    if (isMascot) drawMascotAt(item, state, time, highlight);
    ctx.restore();
  }
  let nearby: Camera[] = [];
  function draw(time: number) {
    const camera = camAt(time),
      scale = canvas.width / 1600;
    nearby = FADE_STEPS.map((step) => camAt(time + step));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(
      scale * camera.z,
      0,
      0,
      scale * camera.z,
      scale * (800 - camera.x * camera.z),
      scale * (450 - camera.y * camera.z),
    );
    for (const item of layers.base) if (item.events) drawItem(item, time);
    for (const item of layers.art) if (item.events) drawItem(item, time);
    for (const item of layers.base)
      if (item.events && item.parts?.front) drawItem(item, time, true);
    for (const item of layers.math) if (item.events) drawItem(item, time);
    for (const item of layers.dots) if (item.events) drawItem(item, time);
    for (const item of layers.over) if (item.events) drawItem(item, time);
    drawEffects(time);
    for (const item of layers.label) if (item.events) drawItem(item, time);
  }
  function drawEffects(time: number) {
    for (const effect of effects) {
      const burst = effect.kind === "burst",
        progress = (time - effect.at) / (burst ? 0.5 : 0.55);
      if (progress < 0 || progress > 1) continue;
      const origin = pose(effect.item, effect.at),
        size = (effect.item.w || 120) * effect.item.s,
        eased = E.out(progress);
      ctx.fillStyle = tone(burst ? "#F5F5F4" : "#8A8A88", 0);
      ctx.globalAlpha = burst ? 0.95 : 0.5 * (1 - progress);
      for (let i = 0; i < (burst ? 6 : 4); i++) {
        const angle = burst ? (i / 6) * 6.283 + 0.3 : i / 3 - 0.5,
          x =
            origin.x +
            (burst
              ? Math.cos(angle) * size * (0.4 + 0.75 * eased)
              : angle * size * (1 + 1.3 * eased)),
          y =
            origin.y -
            (burst
              ? size * 0.45 - Math.sin(angle) * size * (0.4 + 0.6 * eased)
              : 8 +
                Math.sin(i * 2.1 + 1) * 10 +
                34 * eased * (1 - Math.abs(angle)));
        ctx.beginPath();
        ctx.arc(
          x,
          y,
          (burst ? 5 : 8) * (1 - progress) * (1 + 0.4 * (i % 3)),
          0,
          7,
        );
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }
  return {
    draw,
    /** What a frame asked for before it had a picture. */
    missing,
    /** Find out what the frame at this time needs. */
    probe(time: number) {
      missing.clear();
      draw(time);
    },
    destroy() {
      maskCanvas.width = maskCanvas.height = 0;
    },
  };
}
