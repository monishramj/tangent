// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cueAt,
  MASCOT_ART,
  mathFn,
  mountFilm,
  parseFilm,
  parseFilmArt,
  prepareFilmTex,
} from "./index";
import type { FilmTiming, FilmTex, MountedFilm } from "./index";
import cacheMotion from "./fixtures/cache-motion.txt?raw";
import cacheArt from "./fixtures/cache-art.txt?raw";
import cacheTiming from "./fixtures/cache-timing.json";
import vaxMotion from "./fixtures/vax-motion.txt?raw";
import vaxArt from "./fixtures/vax-art.txt?raw";
import vaxTiming from "./fixtures/vax-timing.json";
import derivMotion from "./fixtures/deriv-motion.txt?raw";
import derivArt from "./fixtures/deriv-art.txt?raw";
import derivTiming from "./fixtures/deriv-timing.json";
import derivTex from "./fixtures/deriv-tex.json";

const timing: FilmTiming = {
  says: ["Start after that then finish"],
  segs: [[0, 8]],
  t: [[0, 1, 2, 3, 4]],
};
const equation: FilmTex = { x: { vb: [0, 0, 1000, 500], g: [] } };
const mounted: MountedFilm[] = [];
const texts = vi.fn();
const bitmapClose = vi.fn();

beforeEach(() => {
  const methods = new Map<PropertyKey, ReturnType<typeof vi.fn>>();
  const context = new Proxy(
    { fillText: texts, globalAlpha: 1, measureText: (text: string) => ({ width: text.length * 10, actualBoundingBoxAscent: 8 }) },
    {
      get(target, key) {
        if (Reflect.has(target, key)) return Reflect.get(target, key);
        if (!methods.has(key)) methods.set(key, vi.fn());
        return methods.get(key);
      },
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    context as unknown as ReturnType<HTMLCanvasElement["getContext"]>,
  );
  vi.stubGlobal("Path2D", class {});
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async (canvas: HTMLCanvasElement) => ({
      width: canvas.width,
      height: canvas.height,
      close: bitmapClose,
    })),
  );
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: false })),
  );
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(
    function (this: HTMLImageElement) {
      queueMicrotask(() => this.onload?.(new Event("load")));
    },
  );
  Object.defineProperties(SVGElement.prototype, {
    getBBox: {
      configurable: true,
      value: () => ({ x: 0, y: 0, width: 100, height: 80 }),
    },
    getTotalLength: { configurable: true, value: () => 100 },
  });
});

afterEach(() => {
  mounted.splice(0).forEach((film) => film.destroy());
  texts.mockClear();
  bitmapClose.mockClear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mount(
  source: string,
  art = "",
  filmTiming = timing,
  tex?: FilmTex,
  reducedMotion = false,
  letterChalk?: number,
  live?: NonNullable<Parameters<typeof mountFilm>[5]>["live"],
) {
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 900;
  const film = mountFilm(
    canvas,
    parseFilm(source),
    parseFilmArt(art),
    filmTiming,
    tex,
    { reducedMotion, letterChalk, live },
  );
  mounted.push(film);
  return film;
}

describe("cue sheets", () => {
  it("accepts quoted cues, unquoted cues and beat markers", () => {
    const film = parseFilm(
      'label tile 800 450 50 "hi"\nSTEPS\nBEAT 1. "Start after" show tile\n1 after that hide tile\n1 "end + 2" show tile',
    );
    expect(film.unreadable).toEqual([]);
    expect(film.steps.map((step) => step.cue)).toEqual([
      "Start after",
      "after that",
      "end + 2",
    ]);
    expect(cueAt(timing, film.steps[0])).toBe(0);
    expect(cueAt(timing, film.steps[1])).toBe(1);
    expect(
      cueAt(
        {
          ...timing,
          segs: [
            [0, 8],
            [9, 12],
          ],
        },
        film.steps[2],
      ),
    ).toBeCloseTo(8.7);
    expect(
      cueAt(
        {
          ...timing,
          segs: [
            [0, 8],
            [8.1, 12],
          ],
        },
        film.steps[2],
      ),
    ).toBe(8);
    expect(cueAt(timing, { ...film.steps[1], cue: "not spoken" })).toBeNull();
  });

  it.each([
    ["cache", cacheMotion, cacheArt, cacheTiming, undefined],
    ["vax", vaxMotion, vaxArt, vaxTiming, undefined],
    [
      "deriv",
      derivMotion,
      derivArt,
      derivTiming,
      derivTex as unknown as FilmTex,
    ],
  ] as const)(
    "mounts the %s fixture",
    async (_name, source, art, timestamps, tex) => {
      expect(parseFilm(source).unreadable).toEqual([]);
      const film = mount(source, art + MASCOT_ART, timestamps as FilmTiming, tex);
      await film.ready;
      expect(
        film.problems.filter((problem) => !problem.startsWith("unknown part:")),
      ).toEqual([]);
      film.draw(5);
    },
  );

  it("reads a sheet with Windows line endings the same way", () => {
    const sheet = cacheMotion.replace(/\r\n/g, "\n");
    expect(parseFilm(sheet.replace(/\n/g, "\r\n"))).toEqual(parseFilm(sheet));
  });

  it("outlines a light grey shape that stands alone in a big drawing, and leaves out grey shading", async () => {
    const drawn: string[] = [];
    vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (this: HTMLImageElement, value: string) {
      drawn.push(decodeURIComponent(value));
      queueMicrotask(() => this.onload?.(new Event("load")));
    });
    Object.defineProperty(SVGElement.prototype, "getBBox", {
      configurable: true,
      value(this: SVGElement) {
        const r = +(this.getAttribute("r") ?? 50);
        return { x: 100 - r, y: 100 - r, width: 2 * r, height: 2 * r };
      },
    });
    const art = (inside: string) => `<svg id="sky" viewBox="0 0 900 350">${inside}</svg>`;
    const sheet = "PLACE\npiece sky sky 800 600 1\nSTEPS\n1 \"Start\" show sky";
    await mount(sheet, art('<circle cx="100" cy="100" r="41" fill="#C9C9C7"/>')).ready;
    expect(drawn.some((svg) => svg.includes('r="41"'))).toBe(true);
    drawn.length = 0;
    await mount(sheet, art('<circle cx="100" cy="100" r="80" fill="#F5F5F4"/><circle cx="100" cy="100" r="41" fill="#C9C9C7"/>')).ready;
    expect(drawn.some((svg) => svg.includes('r="80"'))).toBe(true);
    expect(drawn.some((svg) => svg.includes('r="41"'))).toBe(false);
  });

  it("rejects cue-sheet SVG injection", () => {
    const film = parseFilm(
      'line unsafe #FFFFFF "M0 0 L10 10<script>"\nbar unsafe 0 0 10 10 #nonhex',
    );
    expect(film.items).toEqual([]);
    expect(film.unreadable).toHaveLength(2);
  });
});

describe("computed film maths", () => {
  it("evaluates implicit products, right-associative powers, unary minus and functions", () => {
    expect(mathFn("2x + 3(x-1)")(2)).toBe(7);
    expect(mathFn("-2^2 + 2**3^2")(0)).toBe(508);
    expect(mathFn("sin(pi/2) + sqrt(abs(-4)) + ln(e)")(0)).toBe(4);
  });

  it.each(["alert(1)", "x;2", "x=2", "constructor(x)", "2 + )", "x,2", ""])(
    "rejects %s",
    (source) => {
      expect(() => mathFn(source)).toThrow("cannot read");
    },
  );

  it("draws a derivative, secant and integral from the function, then updates them on move and morph", async () => {
    const film = mount(`
axes ax 800 800 700 700 0 3 0 10
plot curve ax "x^2" 0 3
plot target ax "2x" 0 3
dot first curve 1
dot second curve 2
tangent tangent first 200
through secant first second 200
area area curve 0 2
num result 800 200 50 "{slope tangent} {slope secant} {area area} {x second}"
STEPS
1 Start show result
1 after move second 1 1
1 then morph curve target
`, "", timing, undefined, false, 0);
    await film.ready;
    expect(film.problems).toEqual([]);
    film.draw(0.5);
    expect(texts.mock.calls[texts.mock.calls.length - 1]?.[0]).toBe(
      "2.00 3.00 2.67 2.00",
    );
    film.draw(2.5);
    expect(texts.mock.calls[texts.mock.calls.length - 1]?.[0]).toBe(
      "2.00 2.00 2.67 1.00",
    );
    film.draw(5);
    expect(texts.mock.calls[texts.mock.calls.length - 1]?.[0]).toBe(
      "2.00 2.00 4.00 1.00",
    );
    film.draw(0.5);
    expect(texts.mock.calls[texts.mock.calls.length - 1]?.[0]).toBe(
      "2.00 3.00 2.67 2.00",
    );
  });
});

it("draws words from baked chalk letters, digits of live numbers included", async () => {
  const film = mount(`
axes ax 800 800 700 700 0 3 0 10
plot curve ax "x" 0 3
dot d curve 2
label name 400 200 50 "two bees"
num live 800 200 50 "{x d 1}"
STEPS
1 Start show name live
`);
  await film.ready;
  texts.mockClear();
  film.draw(3);
  expect(film.problems).toEqual([]);
  expect(texts).not.toHaveBeenCalled();
});

describe("pose and camera", () => {
  it("shows, puts and hides at the same pose after seeking backwards", async () => {
    const film = mount(`
point landing 700 450
label tile 400 450 60 "tile"
STEPS
1 after show tile
1 that put tile landing
1 finish hide tile
`);
    await film.ready;
    expect(film.pose("tile", 0)?.opacity).toBe(0);
    expect(film.pose("tile", 1.25)).toMatchObject({
      x: 400,
      y: 450,
      opacity: 1,
    });
    expect(film.pose("tile", 1.9)?.y).toBeLessThan(450);
    expect(film.pose("tile", 2.5)).toMatchObject({ x: 700, opacity: 1 });
    expect(film.pose("tile", 4.5)?.opacity).toBe(0);
    expect(film.pose("tile", 1.25)?.x).toBe(400);
  });

  it("lights and dims an actor", async () => {
    const film = mount(`
label tile 400 450 60 "tile"
STEPS
1 Start show tile
1 after light tile
1 finish dim tile
`);
    await film.ready;
    expect(film.pose("tile", 2)?.lighting?.["*"]).toMatchObject({
      on: true,
      progress: 1,
    });
    expect(film.pose("tile", 5)?.lighting?.["*"]).toMatchObject({
      on: false,
      progress: 1,
      was: true,
    });
  });

  it("holds an equation that reaches 10% beyond the frame", async () => {
    const film = mount(
      'math eq 1710 450 100 "x"\nSTEPS\n1 Start cam 800 450 1\n1 Start show eq',
      "",
      timing,
      equation,
      true,
    );
    await film.ready;
    const camera = film.cameraAt(4);
    expect((1760 - camera.x) * camera.z + 800).toBeLessThan(1600);
    expect((1660 - camera.x) * camera.z + 800).toBeGreaterThan(0);
    expect(film.audit().some((problem) => problem.includes("cut off"))).toBe(
      false,
    );
    expect(film.cameraAt(6)).toEqual(camera);
  });

  it("draws a curve whose range runs leftwards", async () => {
    const draws = async (range: string) => {
      const film = mount(`axes ax 800 760 900 650 -2 2 0 4\nplot arm ax "x^2" ${range}\nSTEPS\n1 Start show arm`);
      await film.ready;
      const context = document.createElement("canvas").getContext("2d")!;
      vi.mocked(context.fill).mockClear();
      film.draw(4);
      return vi.mocked(context.fill).mock.calls.length;
    };
    expect(await draws("0 -2")).toBe(await draws("0 2"));
    expect(await draws("0 -2")).toBeGreaterThan(0);
  });

  it("fades a label out before a moving camera cuts it in half", async () => {
    const film = mount(
      'axes ax 600 760 900 650 -2 2 0 4\nlabel name 400 180 48 "Curve"\nSTEPS\n1 Start cam 600 450 1\n1 Start show name\n1 finish cam 600 620 1.7', "", timing, undefined, false, 0);
    await film.ready;
    const drawn: { alpha: number; top: number }[] = [];
    const context = document.createElement("canvas").getContext("2d")!;
    texts.mockImplementation(() => {
      const camera = film.cameraAt(now);
      drawn.push({ alpha: context.globalAlpha, top: (156 - camera.y) * camera.z + 450 });
    });
    let now = 2;
    for (; now < 6; now += 0.05) film.draw(now);
    expect(drawn[0].alpha).toBe(1);
    expect(drawn.some(({ alpha }) => alpha > 0 && alpha < 1)).toBe(true);
    expect(drawn.every(({ alpha, top }) => alpha < 0.05 || top > -28)).toBe(true);
    texts.mockReset();
  });

  it("audits overlap, cut-off labels and small or wide equations", async () => {
    const film = mount(
      `
label left 800 450 60 "hello"
label right 800 450 60 "world"
label edge 10 450 60 "cut off"
math tiny 900 200 50 "x"
math wide 1500 650 110 "wide"
STEPS
1 Start show left right edge tiny wide
`,
      "",
      timing,
      { ...equation, wide: { vb: [0, 0, 7000, 500], g: [] } },
    );
    await film.ready;
    expect(film.audit()).toEqual(
      expect.arrayContaining([
        expect.stringContaining("left overlaps right"),
        expect.stringContaining("edge cut off"),
        expect.stringContaining("tiny equation too small"),
        expect.stringContaining("wide cut off"),
      ]),
    );
  });

  it("releases all three chalk variants and the measuring SVG", async () => {
    const film = mount(
      "bar tile 800 450 50 50 #FFFFFF\nSTEPS\n1 Start show tile",
    );
    await film.ready;
    expect(document.querySelector("svg[style]")).toBeNull();
    film.destroy();
    film.destroy();
    expect(bitmapClose).toHaveBeenCalledTimes(3);
  });

  it("removes measuring SVG and settles ready when destroyed during preparation", async () => {
    const film = mount(
      "bar tile 800 450 50 50 #FFFFFF\nSTEPS\n1 Start show tile",
      "",
      timing,
      {},
    );
    film.destroy();
    await film.ready;
    expect(document.querySelector("svg[style]")).toBeNull();
    expect(bitmapClose).not.toHaveBeenCalled();
  });
});

it("beside a playing film: draws what is on screen first, then the rest", async () => {
  const film = mount("bar later 300 450 60 50 #FFFFFF\nbar tile 800 450 50 50 #FFFFFF\nSTEPS\n1 Start show tile\n1 finish show later", "",
    timing, {}, false, undefined, { pace: () => "gentle", at: () => 0.5 });
  await film.usable;
  const first = vi.mocked(createImageBitmap).mock.calls.length;
  await film.ready;
  expect([first, vi.mocked(createImageBitmap).mock.calls.length]).toEqual([1, 6]);
  expect([film.moving(0.5), film.moving(3)]).toEqual([true, false]);
});

describe("art and LaTeX", () => {
  it("rebuilds only allowlisted SVG elements and attributes", () => {
    const art =
      parseFilmArt(`<svg id="tile" viewBox="0 0 50 40" data-spots="exit:20,35">
      <script>bad()</script><foreignObject><div>bad</div></foreignObject>
      <g id="tile-arm" data-pivot="10,20" transform="rotate(2 0 0)">
        <path d="M0 0 L10 10" onclick="bad()" href="https://example.com" style="fill:red" fill="url(#bad)" stroke="#F5F5F4"/>
        <rect width="20" height="10" rx="5"/>
      </g></svg>`);
    expect(art.tile.spots.exit).toEqual([20, 35]);
    expect(art.tile.html).toContain('data-pivot="10,20"');
    expect(art.tile.html).toContain('stroke="#F5F5F4"');
    expect(art.tile.html).toContain('d="M0 0 L10 10"');
    expect(art.tile.html).not.toMatch(
      /script|foreignObject|onclick|href|style=|url\(/,
    );
  });

  it("prepares fraction glyphs and returns per-equation errors", async () => {
    const fraction = String.raw`\frac{[[a|x^2]]}{h}`;
    const malformed = String.raw`\frac{`;
    const unsafe = String.raw`\href{https://example.com}{x}`;
    const cssId = String.raw`\cssId{outside}{x}`;
    const outlines = await prepareFilmTex([fraction, malformed, unsafe, cssId]);
    const result = outlines[fraction];
    expect(result).not.toHaveProperty("error");
    if ("error" in result) throw new Error(result.error);
    expect(result.g).toHaveLength(4);
    expect(result.g.filter((glyph) => glyph.ids.includes("a"))).toHaveLength(2);
    expect(result.g.some((glyph) => glyph.c === "bar")).toBe(true);
    for (const bad of [malformed, unsafe, cssId])
      expect(outlines[bad]).toHaveProperty("error");
  });

  it("reproduces the saved derivative-film outlines", async () => {
    expect(await prepareFilmTex(Object.keys(derivTex))).toEqual(derivTex);
  });
});

it("describes visible film elements and projects their bounds through the camera", async () => {
  const film = mount(`
axes ax 800 700 600 400 0 3 0 4
plot curve ax "x" 0 3
dot marker curve 1
area shaded curve 0 2
num value 800 120 50 "x = {x marker 1}"
math equation 800 235 90 "x"
label hidden 800 450 60 "Hidden"
STEPS
1 after show ax curve marker shaded value equation
1 that cam 800 450 1.2
1 that light value
1 finish hide value
`, "", timing, equation);
  await film.ready;
  expect(film.problems).toEqual([]);
  expect(film.visible(0)).toEqual([]);
  const time = 3.8;
  const items = film.visible(time);
  const get = (id: string) => items.find(item => item.id === id);
  const { z, x, y } = film.cameraAt(time);
  expect(get("ax")?.box).toEqual([(500 - x) * z + 800, (300 - y) * z + 450, (1100 - x) * z + 800, (700 - y) * z + 450]);
  expect(get("curve")).toMatchObject({ type: "plot", state: "x", box: get("ax")?.box });
  expect(get("shaded")?.box).toEqual(get("ax")?.box);
  expect(get("marker")?.box[0]).toBeCloseTo((700 - 22 - x) * z + 800);
  expect(get("value")).toMatchObject({ type: "live number", state: "x = 1.0, lit" });
  expect(get("equation")).toMatchObject({ type: "math", state: "x" });
  expect(get("hidden")).toBeUndefined();
  expect(film.visible(6).some(item => item.id === "value")).toBe(false);
});

it("rejects a failed raster bake in strict quality mode while Auto still draws other artwork", async () => {
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (this: HTMLImageElement) {
    queueMicrotask(() => this.onerror?.(new Event("error")));
  });
  const canvas = document.createElement("canvas");
  canvas.width = 3840;
  canvas.height = 2160;
  const sheet = parseFilm('PLACE\npiece sky sky 800 600 1\nSTEPS\n1 "Start" show sky');
  const art = parseFilmArt('<svg id="sky" viewBox="0 0 100 100"><circle cx="50" cy="50" r="45" fill="#F5F5F4"/></svg>');
  const fixed = mountFilm(canvas, sheet, art, timing, {}, { strictRasters: true });
  mounted.push(fixed);
  await expect(fixed.ready).rejects.toThrow("could not be drawn");
  const automatic = mountFilm(canvas, sheet, art, timing, {});
  mounted.push(automatic);
  await expect(automatic.ready).resolves.toBeUndefined();
  expect(automatic.problems.some(p => p.startsWith("could not draw "))).toBe(true);
});
