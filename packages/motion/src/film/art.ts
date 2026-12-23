export const SVG_NS = "http://www.w3.org/2000/svg";
export type Point = { x: number; y: number };
export type Pair = [number, number];
export type FilmArt = Record<
  string,
  { w: number; h: number; spots: Record<string, Pair>; html: string }
>;

const geometry = new Set(
  "x y cx cy r rx ry width height stroke-width".split(" "),
);
const elements = new Set(["g", "path", "circle", "ellipse", "rect"]);
const numberPattern = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;
const bounded = (value: number) =>
  Number.isFinite(value) && Math.abs(value) <= 100_000;
const numeric = (value: string) =>
  value.replace(numberPattern, "") === "" &&
  value !== "" &&
  bounded(Number(value));
export const validColour = (value: string) =>
  /^(?:#[\da-f]{3}|#[\da-f]{6}|none)$/i.test(value);
export const validPath = (value: string) =>
  value.length <= 12_000 &&
  /^\s*[Mm]/.test(value) &&
  /^[MmZzLlHhVvCcSsQqTtAa,\s]*$/.test(value.replace(numberPattern, "")) &&
  (value.match(numberPattern) ?? []).every((token) => bounded(Number(token)));

function validTransform(value: string): boolean {
  if (value.length > 400) return false;
  const arities: Record<string, number[]> = {
    translate: [1, 2],
    scale: [1, 2],
    rotate: [1, 3],
    matrix: [6],
    skewX: [1],
    skewY: [1],
  };
  const pattern = /(translate|scale|rotate|matrix|skewX|skewY)\(([^()]*)\)/g;
  return (
    !value.replace(pattern, "").replace(/[\s,]/g, "") &&
    [...value.matchAll(pattern)].every(([, name, args]) => {
      const values = args.trim().split(/[\s,]+/);
      return arities[name].includes(values.length) && values.every(numeric);
    })
  );
}

function spotEntries(value: string): [string, Pair][] {
  return [...value.matchAll(/(\w{1,64}):\s*(-?[\d.]+),\s*(-?[\d.]+)/g)]
    .map(([, name, x, y]): [string, Pair] => [name, [Number(x), Number(y)]])
    .filter(([, pair]) => pair.every(bounded));
}

function attribute(name: string, value: string): boolean {
  if (value.length > 12_000) return false;
  if (geometry.has(name)) return numeric(value);
  switch (name) {
    case "d":
      return validPath(value);
    case "id":
      return /^[\w-]{1,64}$/.test(value);
    case "fill":
    case "stroke":
      return validColour(value);
    case "stroke-linecap":
      return /^(butt|round|square)$/.test(value);
    case "stroke-linejoin":
      return /^(miter|round|bevel)$/.test(value);
    case "transform":
      return validTransform(value);
    case "data-pivot":
      return (
        value.split(",").length === 2 &&
        value.split(",").every((part) => numeric(part.trim()))
      );
    case "data-spots":
      return /^[\w:\s.,-]{1,2000}$/.test(value);
    default:
      return false;
  }
}

function xml(source: string): Document | undefined {
  if (source.length > 500_000 || /<!DOCTYPE|<!ENTITY/i.test(source)) return;
  const parsed = new DOMParser().parseFromString(source, "image/svg+xml");
  if (!parsed.getElementsByTagName("parsererror").length) return parsed;
}

function rebuildChildren(
  source: Element,
  target: Element,
  budget: { remaining: number },
  depth = 0,
): void {
  if (depth >= 24) return;
  for (const child of Array.from(source.children)) {
    if (budget.remaining-- <= 0) return;
    if (child.namespaceURI !== SVG_NS || !elements.has(child.localName))
      continue;
    const clean = target.ownerDocument.createElementNS(SVG_NS, child.localName);
    for (const attr of Array.from(child.attributes)) {
      if (!attr.namespaceURI && attribute(attr.name, attr.value))
        clean.setAttribute(attr.name, attr.value);
    }
    target.append(clean);
    if (child.localName === "g")
      rebuildChildren(child, clean, budget, depth + 1);
  }
}

/** A film art sheet contains sibling SVGs, optionally surrounded by Markdown fences. */
export function parseFilmArt(source: string): FilmArt {
  const art: FilmArt = Object.create(null);
  if (source.length > 500_000) return art;
  const blocks = /<svg\b[^>]*>[\s\S]*?<\/svg\s*>/g;
  let count = 0;
  for (const [block] of source.matchAll(blocks)) {
    if (++count > 96) break;
    const document = xml(`<sheet xmlns="${SVG_NS}">${block}</sheet>`);
    const root = document?.documentElement.firstElementChild;
    if (!root || root.namespaceURI !== SVG_NS || root.localName !== "svg")
      continue;
    const name = root.getAttribute("id") ?? "";
    const dimensions = (root.getAttribute("viewBox") ?? "")
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    const [x, y, w, h] = dimensions;
    if (
      !attribute("id", name) ||
      dimensions.length !== 4 ||
      x !== 0 ||
      y !== 0 ||
      !bounded(w) ||
      !bounded(h) ||
      w <= 0 ||
      h <= 0
    )
      continue;
    const clean = root.ownerDocument.createElementNS(SVG_NS, "g");
    rebuildChildren(root, clean, { remaining: 512 });
    art[name] = {
      w,
      h,
      spots: Object.assign(
        Object.create(null),
        Object.fromEntries(spotEntries(root.getAttribute("data-spots") ?? "")),
      ),
      html: new XMLSerializer()
        .serializeToString(clean)
        .replace(/^<g[^>]*>|<\/g>$|^<g[^>]*\/>$/g, ""),
    };
  }
  return art;
}

// Rebuild supplied records too, so callers cannot bypass the allowlist with hand-built HTML.
export function appendFilmArt(target: SVGGElement, html: string): void {
  const document = xml(`<g xmlns="${SVG_NS}">${html}</g>`);
  if (document)
    rebuildChildren(document.documentElement, target, { remaining: 512 });
}
