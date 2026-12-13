// What is ON SCREEN right now, as compact text for the tutor prompt (a cheap model can't see pixels reliably).
// Pure: (scene, applyEventsAt state) -> lines like `arr (Array): [9, 4, 7, 1, 3], slot 0 highlighted`.
import type { Scene, SceneObject, TreeNode } from "../dsl/schema";
import { levelAt } from "../dsl/level";
import { fractionText } from "../dsl/partition";
import { codeLines } from "./codeLines";
import { fromLevel } from "../dsl/trees/shared";
import type { ObjState, SceneState } from "./scene";
import type { GraphSnap, SeqSnap } from "../dsl/components";
import { chartLabelProgress, chartProgress } from "./chart";
import { averages, decimal } from "../dsl/averages";
import { counterValue, formatCount } from "./geometry";
import { area, type Dist } from "../dsl/stats";

const SEEN = 0.05; // opacity / highlight threshold
const MAX_LINE = 240;
const MAX_TOTAL = 4000;

const q = (s: string) => JSON.stringify(s.length > 80 ? s.slice(0, 79) + "…" : s);
const pt = (p: unknown) => typeof p === "string" ? p : Array.isArray(p) ? `(${p.map(n => Number(n).toFixed(2)).join(", ")})` : "?";
const onScreen = (s: ObjState | undefined) => !!s && s.visible && s.opacity > SEEN;

function treeKeys(init: Extract<SceneObject, { type: "Tree" }>["init"]): string {
  const root: TreeNode | null = Array.isArray(init) ? fromLevel(init) : init;
  const out: string[] = [], queue: (TreeNode | null)[] = [root];
  while (queue.length) { // level order
    const n = queue.shift();
    if (!n) continue;
    out.push(n.keys.join("|"));
    queue.push(...n.children);
  }
  return out.join(", ");
}

/** The detail part of one object's line (everything after `id (type)`), plus its type tag. */
function detail(o: SceneObject, s: ObjState): { tag: string; info: string } {
  const hl = s.hl > SEEN ? "highlighted" : "";
  const parts = (...xs: (string | false | undefined)[]) => xs.filter(Boolean).join(", ");
  const d = o as Record<string, unknown> & SceneObject;
  switch (o.type) {
    case "text": case "KineticText": return { tag: o.type, info: parts(q(o.text), hl) };
    case "Math": return { tag: "Math", info: parts(o.tex, hl) };
    case "shape": return { tag: `shape ${o.shape}`, info: parts(o.label && q(o.label), o.sublabel && q(o.sublabel), hl) };
    case "icon": return { tag: `icon ${o.name}`, info: parts(o.label && q(o.label), hl) };
    case "emoji": return { tag: `emoji ${o.char}`, info: parts(o.label && q(o.label), hl) };
    case "person": return { tag: `stick figure, pose ${s.pose ?? o.pose}`, info: parts(o.label && q(o.label), hl) };
    case "gif": return { tag: "reaction gif", info: parts(o.query && q(o.query), o.caption && `caption ${q(o.caption)}`) };
    case "level": {
      const level = levelAt(o,Number(s.snap ?? 0));
      return {tag:o.kind,info:parts(level.previous && "from " + level.previous,
        (s.snapP ?? 1) < 1 ? "moving to " + level.label : level.label, "capacity " + level.capacity, "slot[0] surface, slot[1] capacity")};
    }
    case "groups": return {tag:"grouping",info:parts(o.count + " " + o.motif, s.snap === 1 && o.groups + " groups", "slot[i] in dealing order")};
    case "fraction": return {tag:o.kind,info:parts(fractionText(o), s.snap === 1 && (s.snapP ?? 1) === 1 && "same area as " + fractionText(o,true), o.kind === "wheel" ? "slot[0] clockwise from top" : "slot[0] from left")};
    case "averages": {
      const step = Number(s.snap), { sorted, median, mean } = averages(o, step);
      return { tag: "ordered observations", info: parts(sorted.join(", "), step >= 1 && "median " + median, step >= 2 && "mean " + decimal(mean)) };
    }
    case "chart": {
      const points = o.labels.flatMap((label, i) => chartLabelProgress(o, i, chartProgress(o, s, i)) > SEEN ? [`${label}=${o.values[i]}`] : []);
      return { tag: `${o.kind} chart`, info: parts(points.join(", "), hl, points.length > 0 && "slot[0] onward, left to right") };
    }
    case "share": return { tag: "percent grid", info: parts(`${Math.round(o.value * (s.reveal ?? 1))} of 100 shaded`, s.snap === 1 && `${100-o.value} remaining`, hl) };
    case "counter": return { tag: "counter", info: parts(formatCount(counterValue(o.from, o.to, s.reveal ?? 1), o.decimals, o.prefix, o.suffix), o.label && q(o.label)) };
    case "flow": return { tag: "flow", info: parts(`nodes ${o.nodes.map(n => q(n.label)).join(", ")}`,
      o.edges.length > 0 && `edges ${o.edges.map(e => `${e.from}→${e.to}${e.label ? ` ${q(e.label)}` : ""}`).join(", ")}`) };
    case "table": {
      const row = s.row ?? o.highlightRow;
      const rows = o.rows.map((r, i) => `${i === row ? "*" : ""}[${r.join(" | ")}]`).join(" ");
      return { tag: "table", info: parts(`[${o.headers.join(" | ")}] ${rows}`, row !== undefined && `row ${row} highlighted`) };
    }
    case "code": {
      const lines = codeLines(o.lines,s.reveal).flatMap((l,i) => l.trim() ? [i + ": " + l.trim()] : []).join(" / ");
      const r = s.range;
      return { tag: "code", info: parts(lines, r && (r[0] === r[1] ? `line ${r[0]} highlighted` : `lines ${r[0]}-${r[1]} highlighted`)) };
    }
    case "figure": return { tag: "figure", info: parts(o.src.split("/").pop() ?? o.src, typeof d.caption === "string" && q(d.caption)) };
    case "bits": return { tag: "bits", info: parts(o.bits, o.label && q(o.label)) };
    case "stack": return { tag: "stack", info: o.frames.map(f => `${f.label}: ${f.items.join(", ")}`).join(" / ") };
    case "arrow": case "line": return { tag: `${o.type} ${pt(o.from)}→${pt(o.to)}${o.label ? `, label ${q(o.label)}` : ""}`, info: parts(s.pulse !== undefined && "signal moving", hl) };
    case "axes": return { tag: "axes", info: `x ${o.x.join("..")}, y ${o.y.join("..")}` };
    case "plot": return { tag: "plot", info: `y = ${o.expr}` };
    case "media": return { tag: "media", info: o.src.split("/").pop() ?? o.src };
    case "Array": {
      const slots = s.slots ?? o.init.map(value => ({ value, hl: 0 }));
      const lit = slots.flatMap((x, i) => x.hl > SEEN ? [i] : []);
      return { tag: "Array", info: parts(`[${slots.map(x => x.value).join(", ")}]`, lit.length > 0 && `slot${lit.length > 1 ? "s" : ""} ${lit.join(", ")} highlighted`, hl) };
    }
    case "Tree": {
      const lit = Object.entries(s.valHl ?? {}).filter(([, v]) => v > SEEN).map(([k]) => k);
      return { tag: `Tree ${o.kind}`, info: parts(`keys in level order: ${treeKeys(s.treeInit === undefined ? o.init : s.treeInit)}`, lit.length > 0 && `${lit.join(", ")} highlighted`, hl) };
    }
    case "Stack": case "Queue": case "LinkedList": {
      const items = (s.snap as SeqSnap | undefined)?.items ?? o.init.map((v, i) => ({ k: `i${i}`, v }));
      const lit = items.flatMap((x, i) => (s.keyHl?.[x.k] ?? 0) > SEEN ? [i] : []);
      const order = o.type === "Stack" ? "bottom→top" : o.type === "Queue" ? "front→back" : "head→tail";
      return { tag: o.type, info: parts(o.label && q(o.label), `${order} [${items.map(x => x.v).join(", ")}]`, lit.length > 0 && `position ${lit.join(", ")} highlighted`) };
    }
    case "Graph": {
      const g = s.snap as GraphSnap | undefined;
      return { tag: `${o.directed ? "directed " : ""}graph`, info: parts(`edges ${o.edges.map(e => `${e.from}${o.directed ? "→" : "-"}${e.to}${e.w !== undefined ? `(${e.w})` : ""}`).join(", ")}`,
        g?.mode && `${g.mode.toUpperCase()} visit order ${g.visited.join(", ") || "none yet"}`, g?.mode && g.frontier.length > 0 && `${g.mode === "dfs" ? "stack" : "queue"} ${g.frontier.join(", ")}`, g?.current && `at ${g.current}`) };
    }
    case "numberline": return { tag: "number line", info: `${o.min} to ${o.max}` };
    case "matrix": return { tag: "matrix", info: parts(o.label && q(o.label), `[${o.rows.map(r => r.join(" ")).join("; ")}]`, s.hl > SEEN && s.row !== undefined && `row ${s.row} highlighted`, s.hl > SEEN && s.col !== undefined && `column ${s.col} highlighted`) };
    case "distribution": {
      const params = o.kind === "normal" ? `mean ${o.mean}, sd ${o.sd}` : o.kind === "uniform" ? `on [${o.min}, ${o.max}]` : `n ${o.n}, p ${o.p}`;
      const shaded = o.a !== undefined || o.b !== undefined;
      return { tag: `${o.kind} distribution`, info: parts(params, shaded && `shaded ${o.a ?? "-∞"} to ${o.b ?? "∞"}, area ${area(o as Dist, o.a, o.b).toFixed(3)}`) };
    }
    case "mark": return { tag: `${o.mark} mark`, info: `on ${o.target}${o.text ? ` (${q(o.text)})` : ""}` };
    case "texture": return { tag: "background texture", info: o.pattern };
    default: return { tag: (o as { type: string }).type, info: hl };
  }
}

const cap = (s: string) => s.length > MAX_LINE ? s.slice(0, MAX_LINE - 1) + "…" : s;

function visibleSlots(o: SceneObject, s: ObjState): number[] | undefined {
  const range = (n:number) => Array.from({length:n},(_,i)=>i);
  switch (o.type) {
    case "code": return codeLines(o.lines,s.reveal).flatMap((l,i)=>l.trim()?[i]:[]);
    case "chart": return o.values.flatMap((_,i)=>chartLabelProgress(o,i,chartProgress(o,s,i)) > SEEN ? [i] : []);
    case "groups": return range(o.count);
    case "fraction": return range(o.denominator * (s.snap === 1 && (s.snapP ?? 1) === 1 ? o.split ?? 1 : 1));
    case "level": return [0,1];
    case "averages": return range(o.values.length);
    case "Array": return range(o.init.length);
    case "Queue": case "Stack": case "LinkedList": return range((s.snap as SeqSnap).items.length);
    default: return undefined;
  }
}

/** Visible objects as `{ id, type, state }`, ready for the tutor's `buildTutorContext({ objects })`. */
export function visibleObjects(scene: Scene, state: SceneState): { id: string; type: string; state?: string; slots?: number[] }[] {
  return scene.objects.flatMap(o => {
    const s = state.objects.get(o.id);
    if (!onScreen(s)) return [];
    const { tag, info } = detail(o, s!);
    return [{ id: o.id, type: tag, slots: visibleSlots(o,s!), ...(info ? { state: cap(info) } : {}) }];
  });
}

/** Compact multi-line description of what is on screen: one line per visible object. */
export function describeScene(scene: Scene, state: SceneState): string {
  const lines = visibleObjects(scene, state).map(o => cap(`${o.id} (${o.type})${o.state ? ": " + o.state : ""}`));
  if (state.reaction) lines.push(`(a reaction gif is playing: ${q(state.reaction)})`);
  let out = lines.length ? lines.join("\n") : "(nothing on screen)";
  if (out.length > MAX_TOTAL) out = out.slice(0, MAX_TOTAL - 1) + "…";
  return out;
}
