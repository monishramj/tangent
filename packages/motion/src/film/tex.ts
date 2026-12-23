import { identity, multiply, type Matrix } from "./geometry";

export interface FilmGlyph {
  d: string;
  m: Matrix;
  ids: string[];
  c: string;
}
export interface FilmEquation {
  vb: [number, number, number, number];
  g: FilmGlyph[];
}
export type FilmTex = Record<string, FilmEquation | { error: string }>;

function transform(source = ""): Matrix {
  let matrix = identity;
  for (const [, kind, args] of source.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const [x, y, z, d, e, f] = args
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    const next: Matrix =
      kind === "translate"
        ? [1, 0, 0, 1, x, y || 0]
        : kind === "scale"
          ? [x, 0, 0, y ?? x, 0, 0]
          : [x, y, z, d, e, f];
    matrix = multiply(matrix, next);
  }
  return matrix;
}

async function loadConverter() {
  const [
    { mathjax },
    { TeX },
    { SVG },
    { liteAdaptor },
    { RegisterHTMLHandler },
  ] = await Promise.all([
    import("mathjax-full/js/mathjax.js"),
    import("mathjax-full/js/input/tex.js"),
    import("mathjax-full/js/output/svg.js"),
    import("mathjax-full/js/adaptors/liteAdaptor.js"),
    import("mathjax-full/js/handlers/html.js"),
    import("mathjax-full/js/input/tex/ams/AmsConfiguration.js"),
    import("mathjax-full/js/input/tex/html/HtmlConfiguration.js"),
  ]);
  const adaptor = liteAdaptor();
  RegisterHTMLHandler(adaptor);
  const document = mathjax.document("", {
    InputJax: new TeX({
      packages: ["base", "ams", "html"],
      maxBuffer: 4096,
      maxMacros: 300,
    }),
    OutputJax: new SVG({ fontCache: "none" }),
  });
  return (tex: string): FilmEquation => {
    let named = tex;
    let previous: string;
    do {
      previous = named;
      named = named.replace(
        /\[\[([a-z]\w{0,63})\|((?:(?!\[\[|\]\]).)*)\]\]/gi,
        "\\cssId{$1}{$2}",
      );
    } while (named !== previous);
    const svg = adaptor.firstChild(document.convert(named, { display: true }));
    if (!("children" in svg)) throw new Error("invalid LaTeX SVG");
    const [x, y, width, height] = adaptor
      .getAttribute(svg, "viewBox")
      .split(/\s+/)
      .map(Number);
    const glyphs: FilmGlyph[] = [];
    const round = (m: Matrix): Matrix =>
      m.map((value) => +value.toFixed(4)) as Matrix;

    function walk(
      node: ReturnType<typeof adaptor.firstChild>,
      parent: Matrix,
      ids: string[],
    ): void {
      const kind = adaptor.kind(node);
      if (!("children" in node)) return;
      if (adaptor.getAttribute(node, "data-mml-node") === "merror")
        throw new Error("bad LaTeX");
      const matrix = multiply(
        parent,
        transform(adaptor.getAttribute(node, "transform")),
      );
      const id = adaptor.getAttribute(node, "id");
      const names = id && !/^mjx/.test(id) ? [...ids, id] : ids;
      const path = adaptor.getAttribute(node, "d");
      if (kind === "path" && path)
        glyphs.push({
          d: path,
          m: round(matrix),
          ids: names,
          c: adaptor.getAttribute(node, "data-c") || "p",
        });
      if (kind === "rect") {
        const [x, y, w, h] = ["x", "y", "width", "height"].map(
          (attr) => +(adaptor.getAttribute(node, attr) || 0),
        );
        glyphs.push({
          d: "M0 0H1V1H0Z",
          m: round(multiply(matrix, [w, 0, 0, h, x, y])),
          ids: names,
          c: "bar",
        });
      }
      if (glyphs.length > 256) throw new Error("too many LaTeX glyphs");
      for (const child of adaptor.childNodes(node)) walk(child, matrix, names);
    }

    walk(svg, identity, []);
    return { vb: [x, y, width, height], g: glyphs };
  };
}

let converter: ReturnType<typeof loadConverter> | undefined;
const blocked =
  /\\(?:href|url|require|style|class|cssId|html\w*|includegraphics|input|csname|catcode|def|gdef|edef|xdef|let|futurelet|newcommand|renewcommand|providecommand|unicode)(?![a-z])/i;

export async function prepareFilmTex(
  equations: Iterable<string>,
): Promise<FilmTex> {
  const results: FilmTex = Object.create(null);
  const unique = [...new Set(equations)].slice(0, 192);
  for (const tex of unique) {
    try {
      if (tex.length > 2048 || blocked.test(tex))
        throw new Error("unsupported LaTeX input");
      results[tex] = (await (converter ??= loadConverter()))(tex);
    } catch (error) {
      results[tex] = {
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
  return results;
}
