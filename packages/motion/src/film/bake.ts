import { SVG_NS, type Pair } from "./art";
import type { ArtNode, LiveItem, Raster } from "./state";

export const CHALK_VARIANTS = 3;
export const CHALK_PAD = 16;
export const ACCENT = "#BC4749";
export const BACKGROUND = "#000000";
/** Scripts and art are written in plain white, greys and near-black. On screen those are cream chalk on black. */
const CHALK: Record<string, string> = { F5F5F4: "#FEFAE0", C9C9C7: "#CFCCAF", "8B8983": "#8D9469", "8A8A88": "#8D9469", "6F6F6D": "#6C7350", "4A4A4D": "#424B2C", "2A2A2C": "#242E16", "0C0C0D": "#000000", "0F1011": "#000000" };
export const painted = (text: string) => text.replace(/#([\da-f]{6})\b/gi, (hex, code: string) => CHALK[code.toUpperCase()] ?? hex);

/** `strength` 1 = the drawings; lower = calmer edges and less grain (letters). */
function chalkFilter(
  variant: number,
  [x, y, width, height]: number[],
  strength: number,
  id: string,
): string {
  return `<filter id="${id}" x="${x}" y="${y}" width="${width}" height="${height}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency=".014" numOctaves="2" seed="${4 + variant}" result="a"/>
<feDisplacementMap in="SourceGraphic" in2="a" scale="${7 * strength}" xChannelSelector="R" yChannelSelector="G" result="b"/>
<feTurbulence type="fractalNoise" baseFrequency=".15" numOctaves="2" seed="${7 + variant}" result="n"/>
<feDisplacementMap in="b" in2="n" scale="${6 * strength}" xChannelSelector="R" yChannelSelector="G" result="r"/>
<feGaussianBlur in="r" stdDeviation="${3 * strength}" result="bl"/>
<feTurbulence type="fractalNoise" baseFrequency=".11 .26" numOctaves="3" seed="${9 + variant}" result="c"/>
<feComposite in="bl" in2="c" operator="arithmetic" k2="1" k3="${0.7 * strength}" k4="${-0.72 * strength}" result="m"/>
<feComponentTransfer in="m" result="d"><feFuncA type="linear" slope="3.4" intercept="0"/></feComponentTransfer>
<feComposite in="r" in2="d" operator="in"/></filter>`;
}

/** How much the chalk work may take now: all it wants, only what a playing film leaves over, or nothing. */
export type Pace = "full" | "gentle" | "wait";
/** How far the chalk can move or blur a point, in film units. */
const CHALK_REACH = 16;
/** Beside a playing film: strips with this many pixels to work out (every shape counts its own), and this long at a time. */
const STRIP_PIXELS = 30_000, SLICE_MS = 12;
/** Just after a frame was drawn. A hidden window has no frames, so not later than that. */
export const afterFrame = () => new Promise<void>((resolve) => {
  const late = setTimeout(resolve, 100);
  requestAnimationFrame(() => setTimeout(() => { clearTimeout(late); resolve(); }));
});

export const emptyRaster = (): Raster => ({
  x: 0,
  y: 0,
  w: 0,
  h: 0,
  normal: [],
  highlighted: [],
});
const inheritedPaint = [
  "fill",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
];

function inheritPaint(element: Element): void {
  for (const attribute of inheritedPaint) {
    const value = element.getAttribute(attribute);
    if (value === null) continue;
    for (const child of Array.from(element.children)) {
      if (!child.hasAttribute(attribute)) child.setAttribute(attribute, value);
    }
  }
}

export function createBaker(
  document: Document,
  resolution: number,
  problems: string[],
  drawings = 1,
  accent = ACCENT,
) {
  // The shaded side of a lit thing: the accent, a fifth darker.
  const shade = "#" + [1, 3, 5].map((i) => Math.round(parseInt(accent.slice(i, i + 2), 16) * 0.78).toString(16).padStart(2, "0")).join("");
  const measuringSvg = document.createElementNS(SVG_NS, "svg");
  measuringSvg.setAttribute(
    "style",
    "position:absolute;width:0;height:0;overflow:hidden",
  );
  document.body.append(measuringSvg);
  const bank = new Map<string, Raster>();
  const jobs: { raster: Raster; variant: number; run: (gentle: boolean) => Promise<void> }[] = [];
  /** Who uses a picture: the earliest one to come decides when it is made. */
  const users = new Map<Raster, Set<LiveItem>>();
  let owner: LiveItem | undefined;
  /** Every piece of artwork is prepared for one item of the film. */
  function forItem(item: LiveItem) { owner = item; }
  function use(raster: Raster): Raster {
    if (owner) users.set(raster, (users.get(raster) ?? new Set()).add(owner));
    return raster;
  }
  const cancel = new Set<() => void>();
  let destroyed = false;
  let since = 0;
  /** Beside a playing film: a few milliseconds of work after each frame, then the next frame first. */
  async function breathe() {
    if (performance.now() - since < SLICE_MS) return;
    await afterFrame();
    since = performance.now();
  }
  let reservedPixels = 0;

  /** Light grey inside a bigger shape is shading, which outlines leave out. On its own it is the drawing (a grey sun). */
  function isShading(element: SVGGraphicsElement, elements: SVGGraphicsElement[]): boolean {
    const a = element.getBBox();
    return elements.some((other) => {
      const b = other.getBBox(), slack = 2;
      return other !== element && b.width * b.height > a.width * a.height &&
        a.x >= b.x - slack && a.y >= b.y - slack &&
        a.x + a.width <= b.x + b.width + slack && a.y + a.height <= b.y + b.height + slack;
    });
  }

  function bake(
    key: string,
    elements: SVGGraphicsElement[],
    scale: number,
    quiet: boolean,
    lit: boolean,
    strength = drawings,
  ): Raster {
    const cached = bank.get(key);
    if (cached) return use(cached);
    const raster = use(emptyRaster());
    const reach = CHALK_REACH * Math.max(1, strength);
    bank.set(key, raster);
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    const sources: { html: string; ink: boolean; area?: number[] }[] = [];
    const serializer = new XMLSerializer();
    for (const element of elements) {
      const bounds = element.getBBox();
      if (bounds.width + bounds.height > 0) {
        left = Math.min(left, bounds.x);
        top = Math.min(top, bounds.y);
        right = Math.max(right, bounds.x + bounds.width);
        bottom = Math.max(bottom, bounds.y + bounds.height);
      }
      let html = serializer
        .serializeToString(element)
        .replace(/ xmlns="[^"]+"/g, "")
        .replace(/ id="[^"]*"/g, "");
      if (quiet) {
        const fill = (element.getAttribute("fill") ?? "").toUpperCase();
        if (fill === "#0C0C0D" || (fill === "#C9C9C7" && isShading(element, elements))) continue;
        const narrowRect =
          element.localName === "rect" &&
          Math.min(bounds.width, bounds.height) <= 24;
        if (fill && fill !== "NONE" && !narrowRect) {
          html = html
            .replace(/ stroke(-width|-linejoin)?="[^"]*"/g, "")
            .replace(
              /fill="[^"]*"/,
              'fill="none" stroke="#8B8983" stroke-width="7" stroke-linejoin="round"',
            );
        }
      }
      // The effect is only worked out around the shape. A moved shape has its bounds elsewhere, so that one gets the whole picture.
      const around = reach / scale + 2 * Math.max(0, ...[...html.matchAll(/stroke-width="([\d.]+)"/g)].map((match) => +match[1]));
      sources.push({
        html,
        ...(/transform=/.test(html) ? {} : { area: [bounds.x - around, bounds.y - around, bounds.width + 2 * around, bounds.height + 2 * around].map((value) => value * scale) }),
        ink:
          /#0C0C0D/i.test(html) &&
          !/#(F5F5F4|C9C9C7|6F6F6D|2A2A2C)/i.test(html),
      });
    }
    if (right < left) return raster;
    const padding =
      CHALK_PAD / scale +
      (elements.some((element) => /stroke/.test(element.outerHTML)) ? 10 : 0);
    Object.assign(raster, {
      x: left - padding,
      y: top - padding,
      w: right - left + 2 * padding,
      h: bottom - top + 2 * padding,
    });
    const width = Math.max(2, Math.ceil(raster.w * scale * resolution));
    const height = Math.max(2, Math.ceil(raster.h * scale * resolution));
    const pixels = width * height * CHALK_VARIANTS * (lit ? 2 : 1);
    if (
      !Number.isFinite(pixels) ||
      width > 4096 ||
      height > 4096 ||
      reservedPixels + pixels > 100_000_000 ||
      jobs.length >= 1800
    ) {
      problems.push(`chalk raster limit: ${key.slice(0, 100)} (${width}×${height}, ${reservedPixels + pixels} pixels)`);
      return raster;
    }
    reservedPixels += pixels;
    const viewBox = [raster.x, raster.y, raster.w, raster.h].map(
      (value) => value * scale,
    );

    const across = width > height, longest = Math.max(width, height); // strips are cut from the long side
    /** One strip of the picture as an image, with the edge the chalk needs around it. Undefined when it failed or was stopped. */
    function strip(variant: number, highlight: boolean, from = 0, size = longest, some = sources): Promise<HTMLImageElement | undefined> {
      return new Promise((resolve) => {
        const image = document.createElement("img");
        const stop = (done?: HTMLImageElement) => {
          image.onload = image.onerror = null;
          cancel.delete(stop);
          resolve(done);
        };
        cancel.add(stop);
        image.onerror = () => stop();
        image.onload = () => stop(image);
        const [x, y, w, h] = viewBox, zoom = Math.min(width / w, height / h);
        const [wide, high] = across ? [size, height] : [width, size];
        const box = size === longest ? viewBox
          : [x - (width / zoom - w) / 2 + (across ? from / zoom : 0), y - (height / zoom - h) / 2 + (across ? 0 : from / zoom), wide / zoom, high / zoom];
        let filters = "";
        const body = some
          .map(({ html, ink, area = box }, i) => {
            if (ink) return `<g transform="scale(${scale})">${painted(html)}</g>`;
            const paint = highlight
              ? html
                  .replace(/#F5F5F4|#8B8983/gi, accent)
                  .replace(/#C9C9C7/gi, shade)
              : html;
            const left = Math.max(area[0], box[0]), up = Math.max(area[1], box[1]);
            const right = Math.min(area[0] + area[2], box[0] + box[2]), down = Math.min(area[1] + area[3], box[1] + box[3]);
            if (right <= left || down <= up) return "";
            filters += chalkFilter(variant, [left, up, right - left, down - up], strength, "c" + i);
            return `<g filter="url(#c${i})"><g transform="scale(${scale})">${painted(paint)}</g></g>`;
          })
          .join("");
        image.src =
          "data:image/svg+xml;charset=utf-8," +
          encodeURIComponent(
            `<svg xmlns="${SVG_NS}" width="${wide}" height="${high}" viewBox="${box.join(" ")}"><defs>${filters}</defs>${body}</svg>`,
          );
      });
    }

    async function rasterize(variant: number, highlight: boolean, gentle: boolean): Promise<void> {
      const scratch = document.createElement("canvas");
      let keepCanvas = false;
      try {
        scratch.width = width;
        scratch.height = height;
        const context = scratch.getContext("2d");
        if (!context) throw new Error("canvas unavailable");
        const bitmapOf = document.defaultView?.createImageBitmap?.bind(document.defaultView);
        // Chalk is slow to draw: beside a playing film a big picture is made in strips, one between two frames.
        const work = sources.map(({ ink, area }) => ink ? 0 : Math.min(width * height, area ? area[2] * area[3] * resolution ** 2 : Infinity));
        const strips = gentle && bitmapOf ? Math.max(1, Math.min(8, Math.ceil(longest / (2 * reach * resolution)), Math.ceil(Math.max(...work) / STRIP_PIXELS))) : 1;
        // Shapes lie on top of each other, so they can be drawn a few at a time too.
        const groups = [sources.slice(0, gentle ? 0 : undefined)];
        if (gentle) sources.forEach((source, i) => {
          const group = groups[groups.length - 1];
          const busy = group.reduce((sum, other) => sum + work[sources.indexOf(other)], 0) / strips;
          if (group.length && busy + work[i] / strips > STRIP_PIXELS) groups.push([source]);
          else group.push(source);
        });
        const long = Math.ceil(longest / strips), edge = Math.ceil(reach * resolution);
        for (const group of groups) for (let from = 0; from < longest; from += long) {
          if (gentle) await breathe();
          if (destroyed) return;
          const image = await (strips > 1 ? strip(variant, highlight, from - edge, long + 2 * edge, group) : strip(variant, highlight, 0, longest, group));
          if (destroyed) return;
          if (!image) throw new Error("image failed");
          if (strips === 1) context.drawImage(image, 0, 0, width, height);
          else {
            context.save();
            context.beginPath();
            if (across) context.rect(from, 0, long, height);
            else context.rect(0, from, width, long);
            context.clip();
            if (across) context.drawImage(image, from - edge, 0, long + 2 * edge, height);
            else context.drawImage(image, 0, from - edge, width, long + 2 * edge);
            context.restore();
          }
          if (strips * groups.length > 1) (await bitmapOf!(scratch, across ? from : 0, across ? 0 : from, 1, 1).catch(() => undefined))?.close(); // drawn now, not all at the end
        }
        const bitmap = await document.defaultView?.createImageBitmap?.(scratch).catch(() => undefined);
        if (destroyed) bitmap?.close();
        else {
          keepCanvas = !bitmap;
          (highlight ? raster.highlighted : raster.normal)[variant] = bitmap ?? scratch;
        }
      } catch {
        if (!destroyed) problems.push("could not draw " + key.slice(0, 100));
      } finally {
        if (!keepCanvas) scratch.width = scratch.height = 0;
      }
    }

    for (let variant = 0; variant < CHALK_VARIANTS; variant++) {
      jobs.push({ raster, variant, run: (gentle) => rasterize(variant, false, gentle) });
      if (lit) jobs.push({ raster, variant, run: (gentle) => rasterize(variant, true, gentle) });
    }
    return raster;
  }

  function tree(
    element: SVGGElement,
    key: string,
    scale: number,
    quiet: boolean,
    lit: boolean,
    names: Record<string, true>,
  ): { children: ArtNode[] } {
    inheritPaint(element);
    const children: ArtNode[] = [];
    let run: SVGGraphicsElement[] = [];
    function flush() {
      if (!run.length) return;
      children.push({
        b: bake(key + "/" + children.length, run, scale, quiet, lit),
      });
      run = [];
    }
    for (const child of Array.from(element.children) as SVGGraphicsElement[]) {
      if (child.localName === "g" && child.id) {
        flush();
        const name = child.id.replace(/^[a-z_]+-/i, "");
        const matrix = child.transform?.baseVal.consolidate()?.matrix;
        const pivot = (child.getAttribute("data-pivot") || "75,100")
          .split(",")
          .map(Number) as Pair;
        const branch = tree(
          child as SVGGElement,
          key + "/" + name,
          scale,
          quiet && !/^glow/.test(name),
          lit,
          names,
        );
        names[name] = true;
        children.push({ ...branch, name, pivot: pivot, transform: matrix });
      } else if (child.localName === "g" && !child.hasAttribute("transform")) {
        inheritPaint(child);
        run.push(...(Array.from(child.children) as SVGGraphicsElement[]));
      } else run.push(child);
    }
    flush();
    return { children };
  }

  /**
   * Draw everything. With `live`, what is on screen at that moment comes first (`usable` is called when it is there),
   * then one chalk variant of the rest in the order it will be seen, then the other variants.
   */
  async function finish(live?: { pace: () => Pace; at: () => number; missing: Set<Raster>; probe: (at: number) => void }, usable = () => {}): Promise<void> {
    try {
      let shown = !live, probed: number | undefined;
      while (jobs.length && !destroyed) {
        const pace = live?.pace() ?? "full";
        if (pace === "wait") { await new Promise((resolve) => setTimeout(resolve, 100)); continue; }
        if (live) {
          const at = live.at(), { missing } = live;
          if (!shown && at !== probed) live.probe(probed = at);
          const first = (raster: Raster) => Math.min(...[...users.get(raster) ?? []].map(({ firstShownAt = 1800 }) => Math.max(0, firstShownAt - at)));
          const rank = new Map(jobs.map((job) => [job, missing.has(job.raster) && !job.variant ? -1 : (job.variant && 1) * 1e4 + first(job.raster)]));
          jobs.sort((a, b) => rank.get(a)! - rank.get(b)!);
          if (!shown && rank.get(jobs[0])! >= 0) { shown = true; usable(); await afterFrame(); continue; } // the film starts first
        }
        await Promise.all(jobs.splice(0, pace === "gentle" ? 1 : 6).map((job) => job.run(pace === "gentle")));
      }
      if (!shown) usable();
    } finally {
      measuringSvg.remove();
    }
  }

  function destroy(): void {
    destroyed = true;
    measuringSvg.remove();
    for (const stop of cancel) stop();
    for (const raster of bank.values()) {
      for (const image of [...raster.normal, ...raster.highlighted]) {
        if (!image) continue;
        if ("close" in image) image.close();
        else if ("width" in image) image.width = image.height = 0;
      }
      raster.normal.length = raster.highlighted.length = 0;
    }
    bank.clear();
    jobs.length = 0;
  }

  return { measuringSvg, forItem, bake, tree, finish, destroy };
}
