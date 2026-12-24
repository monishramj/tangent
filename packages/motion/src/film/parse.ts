import { validColour, validPath, type Point } from "./art";

export type FilmKind =
  | "piece"
  | "bar"
  | "line"
  | "label"
  | "math"
  | "num"
  | "axes"
  | "mark"
  | "plot"
  | "dot"
  | "through"
  | "tangent"
  | "step"
  | "area"
  | "drop";
export interface FilmItem {
  id: string;
  kind: FilmKind;
  x: number;
  y: number;
  s: number;
  w?: number;
  h?: number;
  col?: string;
  d?: string;
  piece?: string;
  size?: number;
  text?: string;
  tex?: string;
  ax?: string;
  on?: string;
  v?: number;
  a?: string | number;
  b?: string | number;
  x0?: number;
  x1?: number;
  y0?: number;
  y1?: number;
  fx?: string;
  wth?: string;
  ring?: boolean;
  len?: number;
  tx?: string[];
}
export interface FilmStep {
  beat: number;
  cue: string;
  verb: string;
  args: string[];
  line: string;
}
export interface Film {
  items: FilmItem[];
  points: Record<string, Point>;
  steps: FilmStep[];
  unreadable: string[];
}
const verbs = new Set(
  "cam show hide put kick on off slide light dim pulse shake mood look move morph strike".split(
    " ",
  ),
);
const numberField = "(-?(?:\\d+\\.?\\d*|\\.\\d+))",
  placementPattern = (pattern: string) =>
    new RegExp(
      "^" +
        pattern
          .replace(/ /g, "\\s+")
          .replace(/#/g, numberField)
          .replace(/@/g, "(\\S+)")
          .replace(/\$/g, '"(.*)"') +
        "(?:\\s+(.*))?$",
    );
const placements: [
  FilmKind,
  RegExp,
  (match: RegExpExecArray) => Partial<FilmItem>,
][] = [
  [
    "math",
    placementPattern("math @ # # # $"),
    (m) => ({ x: +m[2], y: +m[3], size: +m[4], tex: m[5] }),
  ],
  [
    "num",
    placementPattern("num @ # # # $"),
    (m) => ({ x: +m[2], y: +m[3], size: +m[4], text: m[5] }),
  ],
  [
    "axes",
    placementPattern("axes @ # # # # # # # #"),
    (m) => ({
      x: +m[2],
      y: +m[3],
      w: +m[4],
      h: +m[5],
      x0: +m[6],
      x1: +m[7],
      y0: +m[8],
      y1: +m[9],
    }),
  ],
  [
    "mark",
    placementPattern("mark @ @ # $"),
    (m) => ({ ax: m[2], v: +m[3], text: m[4] }),
  ],
  [
    "plot",
    placementPattern("plot @ @ $ # #"),
    (m) => ({
      ax: m[2],
      fx: m[3],
      a: +m[4],
      b: +m[5],
      col: /#(?:[\da-f]{6})\b/i.exec(m[6] || "")?.[0] || "#F5F5F4",
      wth: /with (\S+)/.exec(m[6] || "")?.[1],
    }),
  ],
  [
    "dot",
    placementPattern("dot @ @ #"),
    (m) => ({ on: m[2], v: +m[3], ring: /ring/.test(m[4] || "") }),
  ],
  [
    "through",
    placementPattern("through @ @ @ #"),
    (m) => ({ a: m[2], b: m[3], len: +m[4] }),
  ],
  [
    "tangent",
    placementPattern("tangent @ @ #"),
    (m) => ({ a: m[2], b: m[2], len: +m[3] }),
  ],
  [
    "step",
    placementPattern("step @ @ @"),
    (m) => ({
      a: m[2],
      b: m[3],
      tx: [...(m[4] || "").matchAll(/"([^"]*)"/g)].map((q) => q[1]),
    }),
  ],
  [
    "area",
    placementPattern("area @ @ # #"),
    (m) => ({ on: m[2], a: +m[3], b: +m[4] }),
  ],
  ["drop", placementPattern("drop @ @"), (m) => ({ a: m[2] })],
];
export function parseFilm(source: string): Film {
  const [placementText, stepText = ""] = source
      .slice(0, 250_000)
      .replace(/\r\n/g, "\n")
      .replace(/```\w*|^\s*\*\*(PLACE|STEPS)\*\*/gim, "$1")
      .split(/^\s*STEPS\b.*$/im),
    items: FilmItem[] = [],
    points: Record<string, Point> = Object.create(null),
    unreadable: string[] = [];
  for (const rawLine of placementText.split("\n").slice(0, 1024)) {
    if (items.length >= 192) {
      unreadable.push("too many items");
      break;
    }
    let line = rawLine.trim();
    if (!line || /^PLACE/i.test(line)) continue;
    line = line
      .replace(/^(\S+)\s+(point|bar|line|label)\s/, "$2 $1 ")
      .replace(/^piece\s+/, "");
    let match: RegExpExecArray | null;
    const placement = placements.find((k) => line.startsWith(k[0] + " "));
    if (placement) {
      match = placement[1].exec(line);
      if (match)
        items.push({
          id: match[1],
          kind: placement[0],
          s: 1,
          x: 0,
          y: 0,
          ...placement[2](match),
        });
      else unreadable.push(line);
      continue;
    }
    if ((match = /^point\s+(\S+)\s+(-?[\d.]+)\s+(-?[\d.]+)/.exec(line))) {
      const x = +match[2],
        y = +match[3];
      if (
        [x, y].every(
          (value) => Number.isFinite(value) && Math.abs(value) <= 20_000,
        )
      )
        points[match[1]] = { x, y };
      else unreadable.push(line);
    } else if (
      (match =
        /^bar\s+(\S+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)\s+([\d.]+)\s+(#\w+)/.exec(
          line,
        ))
    )
      items.push({
        id: match[1],
        kind: "bar",
        x: +match[2],
        y: +match[3],
        w: +match[4],
        h: +match[5],
        col: match[6],
        s: 1,
      });
    else if (
      (match = /^line\s+(\S+)\s+(#\w+)\s+"([^"]+)"/.exec(line)) &&
      validColour(match[2]) &&
      validPath(match[3])
    )
      items.push({
        id: match[1],
        kind: "line",
        x: 0,
        y: 0,
        s: 1,
        col: match[2],
        d: match[3],
      });
    else if (
      (match =
        /^label\s+(\S+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)\s+"([^"]*)"/.exec(
          line,
        ))
    )
      items.push({
        id: match[1],
        kind: "label",
        x: +match[2],
        y: +match[3],
        size: +match[4],
        text: match[5],
        s: 1,
      });
    else if (
      (match =
        /^(\S+)\s+([a-z][\w-]*)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)/.exec(
          line,
        ))
    )
      items.push({
        id: match[1],
        kind: "piece",
        piece: match[2],
        x: +match[3],
        y: +match[4],
        s: +match[5],
      });
    else unreadable.push(line);
  }
  const steps: FilmStep[] = [];
  for (const rawLine of stepText.split("\n").slice(0, 2048)) {
    if (steps.length >= 768) {
      unreadable.push("too many steps");
      break;
    }
    const match =
      /^\s*(?:BEAT\s+)?(\d+)\.?\s+"([^"]+)"\s+(\w+)\s*(.*)$/.exec(rawLine) ??
      /^\s*(?:BEAT\s+)?(\d+)\.?\s+(.+?)\s+(cam|show|hide|put|kick|on|off|slide|light|dim|pulse|shake|mood|look|move|morph|strike)\s+(\S.*)$/.exec(
        rawLine,
      );
    if (match && verbs.has(match[3]))
      steps.push({
        beat: +match[1] - 1,
        cue: match[2],
        verb: match[3],
        args: match[4].trim().split(/\s+/).filter(Boolean).slice(0, 40),
        line: rawLine.trim(),
      });
    else if (rawLine.trim()) unreadable.push(rawLine.trim());
  }
  return {
    items: items.filter((item) => {
      const valid =
        Object.values(item).every(
          (value) =>
            typeof value !== "number" ||
            (Number.isFinite(value) && Math.abs(value) <= 20_000),
        ) &&
        (item.kind !== "piece" || (item.s >= 0.01 && item.s <= 20)) &&
        (item.kind !== "bar" || validColour(item.col ?? "")) &&
        (item.kind !== "axes" || (item.x0 !== item.x1 && item.y0 !== item.y1));
      if (!valid) unreadable.push("invalid item " + item.id);
      return valid;
    }),
    points,
    steps,
    unreadable,
  };
}
