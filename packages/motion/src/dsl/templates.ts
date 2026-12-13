// Templates: the LLM picks a layout per beat and fills its slots; this expands each into positioned DSL
// objects and word-anchored actions. Layout, sizing and timing live here, so a weak model can't make a clunky frame.
// Positions are stage fractions on a 16:9 stage. Anchors: a phrase from `say` if it occurs exactly once, else "@f".
import { readings, fits } from "./level";
import { z } from "zod";
import { fraction, grouping, canGroup, canSplit, groupAnswer, fractionText } from "./partition";
import { pictureFor } from "./pictures";
import { canRaise, sample } from "./averages";
import { Tangenter, addTangenter, type Presenter } from "./tangenter";
import { MARKS, Pose, SceneObject, Transition, parseTarget, type Scene, type Action } from "./schema";
import { C, Op, esc, orderedAnchors, at, ctx, frac, heading, leader, occurrences, s, spread, visual, visualAt } from "./tplkit";
import { VOCAB_EXPAND, VOCAB_GUIDE, VOCAB_TEMPLATES, VOCAB_VARIANTS } from "./vocabTemplates";
import * as tCodex from "./tpl/codex";
import * as tAgy from "./tpl/antigravity";
import * as tClaude from "./tpl/claude";
const HUMAN = [tCodex, tAgy, tClaude] as const;
import { PAPER } from "../stage/paper";
import { ACCENT, MOTION } from "../stage/motion";

const Item = z.object({ text: s, ...visual, ...at });
const Side = z.object({ title: s, ...visual, ...at, points: z.array(s).max(3).optional() });
const Node = z.object({ id: z.string().regex(/^[A-Za-z_][\w-]*$/), label: s, icon: s.optional(), shape: z.string().optional(), sub: z.string().optional(), ...at });

export const TEMPLATES = {
  title: z.object({ text: s, kicker: s.optional(), ...visual }),
  stat: z.object({ value: z.number(), share: z.boolean().optional(), remainderAt: s.optional(), ...at, prefix: z.string().optional(), suffix: z.string().optional(), decimals: z.number().int().min(0).max(3).optional(), label: s, ...visual }),
  versus: z.object({ left: Side, right: Side }),
  list: z.object({ title: s.optional(), items: z.array(Item).min(2).max(5) }),
  character: z.object({ pose: Pose.default("explain"), poseTo: Pose.optional(), says: s.optional(), thinks: s.optional(), ...visual,
    other: z.object({ pose: Pose.default("stand"), says: s.optional() }).optional() }),
  diagram: z.object({ title: s.optional(), nodes: z.array(Node).min(2).max(8), edges: z.array(z.object({ from: s, to: s, label: z.string().optional() })).default([]),
    pulse: z.array(z.tuple([s, s])).max(4).optional() }),
  level: z.object({ ...readings, title: s, at:z.array(s).max(4) }).refine(d => fits(d) && d.at.length === d.values.length-1, "Use changing readings within capacity, one cue per change. Percent capacity is 100."),
  groups: z.object({ ...grouping, title:s, ...at, answerAt:s.optional() }).refine(canGroup, "Need at least one item per group"),
  fraction: z.object({ ...fraction, title:s, ...at, answerAt:s.optional() }).refine(canSplit, "Show at most one whole and 24 pieces after cutting"),
  averages: z.object({ ...sample, title: s, label: s.optional(), middleAt: s.optional(), meanAt: s.optional(), ...at, whyAt: s.optional() })
    .refine(canRaise, "raiseTo must exceed the largest observation"),
  worked: z.object({ title: s, steps: z.array(z.object({ tex: s, why: s, ...at })).min(2).max(3) }),
  math: z.object({ steps: z.array(s).min(1).max(4), notes: z.array(z.object({ text: s, ...at })).max(3).optional() }),
  code: z.object({ title: s.optional(), lines: z.array(z.string()).min(1).max(14), highlight: z.array(z.tuple([z.number().int().min(0), z.number().int().min(0)])).max(4).optional() }),
  array: z.object({ id: z.string().regex(/^[A-Za-z_][\w-]*$/).default("arr"), label: s.optional(), values: z.array(z.union([z.number(), z.string()])).min(1).max(10), heap: z.enum(["min", "max"]).optional(), ops: z.array(Op).max(3).default([]) }),
  tree: z.object({ id: z.string().regex(/^[A-Za-z_][\w-]*$/).default("tree"), label: s.optional(), kind: z.string().default("bst"), init: z.unknown(), ops: z.array(Op).max(3).default([]) }),
  chart: z.object({ title: s.optional(), labels: z.array(s).min(1).max(8), values: z.array(z.number()).min(1).max(8), highlight: z.number().int().min(0).optional(), at: z.array(s).max(8).optional() })
    .refine(d => d.labels.length === d.values.length, "Each chart value needs a label"),
  figure: z.object({ src: s, caption: s.optional(), focus: z.array(z.tuple([z.number(), z.number(), z.number(), z.number()])).optional() }),
  gif: z.object({ query: s, caption: s.optional() }),
  callout: z.object({ text: s, sub: s.optional() }),
  table: z.object({ headers: z.array(s).min(1).max(5), rows: z.array(z.array(z.string())).min(1).max(6), highlightRows: z.array(z.number().int().min(0)).optional() }),
  ...VOCAB_TEMPLATES, ...tCodex.TEMPLATES, ...tAgy.TEMPLATES, ...tClaude.TEMPLATES,
} as const;
export type TemplateName = keyof typeof TEMPLATES;
export const VARIANTS: Record<TemplateName, string[]> = {
  title: ["slam", "punch", "words", "stack"], stat: ["center", "side"], versus: ["split", "cards"], list: ["column", "grid", "steps"],
  character: ["left", "right", "duo"], diagram: ["flow-h", "flow-v", "cycle", "hub", "datapath", "layers"], level: ["water","battery"], groups: ["counters","coins","people","tickets","books"], fraction: ["wheel","strip"], averages: ["default"], worked: ["steps"], math: ["derive", "focus"],
  code: ["walk"], array: ["default"], tree: ["default"], chart: ["bars", "line"], figure: ["kenburns"], gif: ["full", "center"],
  callout: ["underline", "box", "punch"], table: ["default"], ...VOCAB_VARIANTS, ...tCodex.VARIANTS, ...tAgy.VARIANTS, ...tClaude.VARIANTS,
};
/** Only change the drawing when its subject or explicit direction changes. */
export function resolveVariant(template: TemplateName, variant: string | undefined, _index: number, beat?: { say:string; data?:unknown }) {
  if (variant && VARIANTS[template].includes(variant)) return variant;
  if (template === "gif") return "full";
  if (template === "queue" || template === "stack") {
    const label = (beat?.data as {label?:unknown} | undefined)?.label;
    const topic = (typeof label === "string" ? label : "") + " " + (beat?.say ?? "");
    if (template === "queue" && /\b(customers?|passengers?|people|shoppers?|waiting line|guests?)\b/i.test(topic)) return "people";
    if (template === "stack" && /\b(books?|textbooks?|novels?)\b/i.test(topic)) return "books";
  }
  if (template === "groups" || template === "fraction" || template === "level") {
    const title = (beat?.data as {title?:unknown} | undefined)?.title;
    const topic = (typeof title === "string" ? title : "") + " " + (beat?.say ?? "");
    if (template === "level") return /\b(batter(?:y|ies)|charging|phone charge)\b/i.test(topic) ? "battery" : "water";
    if (template === "fraction") return /\b(ribbons?|lengths?|meters?|strips?|bars?|ropes?|tape)\b/i.test(topic) ? "strip" : "wheel";
    if (/\b(tickets?|passes|coupons?)\b/i.test(topic)) return "tickets";
    if (/\b(books?|novels?|textbooks?)\b/i.test(topic)) return "books";
    if (/\b(coins?|cents?|tokens?)\b/i.test(topic)) return "coins";
    if (/\b(people|players?|students?|kids?|friends?|children|guests?)\b/i.test(topic)) return "people";
    return "counters";
  }
  return VARIANTS[template][0];
}

const Sticker = z.object({ ...visual, ...at }).refine(x => x.icon || x.emoji, "sticker needs icon or emoji");
export const TemplateBeat = z.object({
  say: s,
  template: z.enum(Object.keys(TEMPLATES) as [TemplateName, ...TemplateName[]]).optional(),
  variant: z.string().optional(),
  data: z.unknown().optional(),
  keep: z.boolean().optional(), // keep the previous beat's objects on screen (build on them with actions)
  sticker: Sticker.optional(),
  tangenter: Tangenter.optional(),
  camera: z.enum(["drift", "zoom", "shake"]).optional(),
  emphasis: z.array(z.object({ text: s.optional(), target: s.optional(), mark: z.enum(MARKS), ...at }).refine(e => e.text || e.target, "emphasis needs text or target")).max(3).optional(),
  energy: z.enum(["calm", "punchy"]).optional(), // calm: slower entrances + slow drift; punchy: faster entrances + a camera punch
  texture: z.enum(["none", "dots", "grid", "scanlines"]).optional(), // subtle background for this frame
  accent: z.boolean().optional(), // tint this beat's key element with the one accent colour
  objects: z.array(z.unknown()).optional(), // escape hatch: raw DSL objects
  actions: z.array(z.unknown()).optional(), // raw DSL actions (e.g. highlight/pulse/op on kept objects)
  cite: z.string().optional(),
  transition: Transition.optional(),
});
export const TemplateScene = z.object({ scene: z.string().optional(), objects: z.array(z.unknown()).default([]), beats: z.array(TemplateBeat).min(1) });
export type TemplateBeat = z.infer<typeof TemplateBeat>;
export type TemplateSceneT = z.input<typeof TemplateScene>;
export type ExpandError = { path: string; message: string; beat?: number };

/** Shape kind from a free-form hint or a datapath label ("ALU" -> alu, "MUX" -> trapezoid, "Data memory" -> cylinder). */
export function shapeFor(hint: string | undefined, label: string): string {
  const k = (hint ?? "").toLowerCase();
  const known = ["rect", "circle", "diamond", "pill", "cylinder", "trapezoid", "hexagon", "parallelogram", "alu", "polygon"];
  if (known.includes(k)) return k;
  if (/decision|if|\?/.test(k)) return "diamond";
  if (/start|end|terminal/.test(k)) return "pill";
  if (/data(base)?|store|disk/.test(k)) return "cylinder";
  if (/input|output|io/.test(k)) return "parallelogram";
  if (/\balu\b/i.test(label)) return "alu";
  if (/\bmux\b/i.test(label)) return "trapezoid";
  return "rect";
}

/** Longest-path layering (cycles broken by input order): node id -> [layer, index within layer]. */
export function layers(nodes: { id: string }[], edges: { from: string; to: string }[]) {
  const order = new Map(nodes.map((n, i) => [n.id, i]));
  const layer = new Map(nodes.map(n => [n.id, 0]));
  for (let pass = 0; pass < nodes.length; pass++)
    for (const e of edges) {
      if (!order.has(e.from) || !order.has(e.to) || order.get(e.to)! <= order.get(e.from)!) continue; // forward edges only
      if (layer.get(e.to)! < layer.get(e.from)! + 1) layer.set(e.to, layer.get(e.from)! + 1);
    }
  const count = new Map<number, number>();
  const pos = new Map<string, [number, number]>();
  for (const n of nodes) { const l = layer.get(n.id)!; const i = count.get(l) ?? 0; count.set(l, i + 1); pos.set(n.id, [l, i]); }
  return { pos, layerCount: Math.max(...layer.values()) + 1, perLayer: count };
}

// Each expander gets parsed data and a variant; it adds objects + actions through the context.
const EXPAND: { [K in TemplateName]: (c: C, d: z.infer<(typeof TEMPLATES)[K]>, v: string) => void } = {
  title(c, d, v) {
    const size = d.text.length > 18 ? .12 : d.text.length > 10 ? .16 : .2, y = d.icon || d.emoji ? .45 : .5;
    if (d.kicker) c.add({ id: c.id("kicker"), type: "text", text: d.kicker.toUpperCase(), x: .5, y: y - size * .5 - .075, size: .04, opacity: .6, maxH: .06, maxW: .84 }, frac(0), { style: "type" });
    const id = c.add({ id: c.id("title"), type: "KineticText", text: d.text, variant: v, x: .5, y, size, maxW: .84, maxH: d.kicker || d.icon || d.emoji ? size + .06 : .42 }, frac(.05));
    if (v === "punch") c.act({ at: frac(.05), do: "camera", shake: .02, duration: .4 });
    visualAt(c, "title_v", d, .5, y + size * .5 + .13, .13, frac(.45));
    void id;
  },
  stat(c, d, v) {
    // A change of 40% is not a share of a whole. Require the writer to
    // distinguish them, and never round a fractional percent to whole dots.
    if (d.share && d.suffix === "%" && !d.prefix && Number.isInteger(d.value) && d.value >= 0 && d.value <= 100) {
      const [when, remainder] = orderedAnchors(c.say, [.14,.7], [d.at, d.remainderAt]);
      const draw = { style: "draw", duration: 1.25, easing: "outExpo", delay: 0 };
      c.add({ id: c.id("stat_label"), type: "text", text: d.label, weight: "bold", x: .07, y: .23,
        align: "left", size: .072, maxW: .42, maxH: .21, opacity: 1 }, "@0", { style: "type" });
      c.key(c.add({ id: c.id("stat"), type: "counter", from: 0, to: d.value, suffix: "%", x: .275, y: .55, size: .235 }, when, draw));
      const grid = c.add({ id: c.id("share"), type: "share", value: d.value, x: .732, y: .5 }, when, draw);
      if (d.remainderAt && remainder === d.remainderAt && d.value < 100) {
        c.act({ at: remainder, do: "transform", target: grid, snap: 1, duration: .75 });
        c.add({ id: c.id("rest"), type: "text", text: (100 - d.value) + "% remaining", x: .275, y: .8,
          size: .055, maxW: .38 }, remainder, { style: "type" });
      }
      return;
    }
    const side = v === "side";
    visualAt(c, "stat_v", d, side ? .27 : .5, side ? .5 : .2, side ? .32 : .13, frac(0));
    c.add({ id: c.id("stat"), type: "counter", from: 0, to: d.value, prefix: d.prefix, suffix: d.suffix, decimals: d.decimals ?? Math.min(4, String(d.value).split(".")[1]?.length ?? 0), x: side ? .66 : .5, y: side ? .42 : .47, size: .22 }, c.anchor(.1, d.at), { duration: 1.2 });
    c.add({ id: c.id("stat_label"), type: "text", text: d.label, x: side ? .66 : .5, y: side ? .64 : .7, size: .054, maxW: side ? .5 : .8 }, frac(.4), { style: "type" });
  },
  versus(c, d, v) {
    const sides = [d.left, d.right];
    const pictures = sides.map(side => side.icon ?? pictureFor(side.title));
    const illustrated = sides.every((side, i) => side.emoji || pictures[i]);
    const ruled = v === "split";
    if (ruled) c.add({ id: c.id("vs"), type: "line", from: [.5,.15], to: [.5,.85], weight: "hair" }, "@0", { style: "draw", duration: .72 });
    const points = sides.reduce((n, side) => n + (side.points?.length ?? 0), 0);
    sides.forEach((side, i) => {
      const edge = i ? "right" : "left", x = i ? .735 : .265;
      const when = c.anchor(i ? .51 : 0, side.at ?? side.title);
      const anchor = side.at && occurrences(c.say, side.at) === 1;
      const y = illustrated ? .55 : points ? .34 : .5;
      c.add({ id: c.id(edge + "_title"), type: "text", text: side.title, weight: "bold",
        x, y, size: illustrated ? .078 : .104, maxW: .4, maxH: .155, opacity: 1, color: i ? PAPER.accent : PAPER.white },
        when, { style: ruled ? "type" : "slide", edge, duration: .55 });
      if (illustrated) {
        if (side.emoji) visualAt(c, edge + "_v", side, x, .29, .255, when);
        else c.add({ id: c.id(edge + "_v"), type: "icon", name: pictures[i], illustrated: true,
          x, y: .29, size: .26 }, when, { style: "stagger", duration: .78 });
      }
      // Keep both columns visible in the eight-object budget.
      const rows = side.points ?? [];
      const combine = points + 2 + Number(ruled) + (illustrated ? 2 : 0) > 8;
      (combine && rows.length ? [rows.join("\n")] : rows).forEach((text, j) => {
        const cue = anchor || occurrences(c.say, side.title) === 1 ? when : frac((i ? .62 : .14) + j * .09);
        c.add({ id: c.id(edge + "_p" + j), type: "text", text, x,
          y: y + (combine ? .22 : .144 + j * .093), size: .052, maxW: .39, maxH: combine ? .25 : .088, opacity: .87 },
          cue, { style: "type", duration: .48, ...(cue === when ? { delay: .18 + j * .1 } : {}) });
      });
    });
  },
  list(c, d, v) {
    const n = d.items.length, top = d.title ? .3 : .22;
    if (d.title) c.add({ id: c.id("list_title"), type: "KineticText", text: d.title, variant: "words", x: .5, y: .13, size: .07 }, frac(0));
    const when = spread(n, d.title ? .12 : 0, .78).map((f, i) => c.anchor(f, d.items[i].at));
    d.items.forEach((it, i) => {
      if (v === "grid") {
        const cols = n <= 3 ? n : Math.ceil(n / 2), row = Math.floor(i / cols), col = i % cols, inRow = Math.min(cols, n - row * cols);
        const x = .5 + (col - (inRow - 1) / 2) * .29, y = (n <= 3 ? .55 : .42 + row * .32) + (d.title ? .03 : 0);
        c.add({ id: c.id(`card${i}`), type: "shape", shape: "rect", x, y, width: .25, height: n <= 3 ? .45 : .28 }, when[i], { style: "draw", duration: MOTION.draw });
        visualAt(c, `card${i}_v`, it, x, y - .06, .12, when[i]);
        c.add({ id: c.id(`card${i}_t`), type: "text", text: it.text, x, y: y + (it.icon || it.emoji ? .08 : 0), size: .056, maxW: .21, maxH: n <= 3 ? .2 : .12, opacity: .95 }, when[i], { style: "type" });
      } else if (v === "steps") {
        const x = .5 + (i - (n - 1) / 2) * Math.min(.24, .86 / n);
        const dot = c.add({ id: c.id(`step${i}`), type: "shape", shape: "circle", label: String(i + 1), x, y: .52, width: .1, height: .178, filled: i === n - 1 }, when[i], { style: "draw", duration: .5 });
        if (i > 0) c.add({ id: c.id(`step${i}_e`), type: "arrow", from: `${c.objects.find(o => o.id.startsWith(`step${i - 1}`))?.id}`, to: dot }, when[i], { style: "draw" });
        visualAt(c, `step${i}_v`, it, x, .33, .09, when[i]);
        c.add({ id: c.id(`step${i}_t`), type: "text", text: it.text, x, y: .71, size: .05, maxW: Math.min(.22, .84 / n), maxH: .2, opacity: .9 }, when[i], { style: "type" });
      } else {
        // the block (icon + longest line) is centred on its estimated width, not pinned to the left
        const size = .052, tw = Math.min(.62, Math.max(...d.items.map(x => x.text.length)) * size * .5 * 9 / 16), x0 = .5 - (tw + .07) / 2;
        const y = top + .02 + i * Math.min(.15, .64 / n);
        visualAt(c, `item${i}_v`, it.icon || it.emoji ? it : { icon: "checkmark-circle" }, x0 + .02, y, .085, when[i]);
        c.add({ id: c.id(`item${i}`), type: "text", text: it.text, x: x0 + .07, y, size, maxW: .62, align: "left", opacity: .95 }, when[i], { style: "slide", edge: "right" });
      }
    });
  },
  character(c, d, v) {
    // Speech bubbles sit above the speaker with a tail pointing down at them; nothing overlaps the head.
    const right = v === "right", duo = v === "duo" && d.other;
    const px = duo ? .25 : right ? .7 : .3;
    const me = c.add({ id: c.id("person"), type: "person", pose: d.pose, facing: right ? "left" : "right", x: px, y: .62, size: .5 }, frac(0), { style: "draw", duration: .6 });
    const bx = duo ? .33 : right ? .5 : .5, tail = duo || !right ? "left" : "right";
    if (d.says) c.add({ id: c.id("says"), type: "shape", shape: "pill", label: d.says, x: bx, y: .17, width: duo ? .32 : .36, height: .14, tail }, frac(.15), { style: "pop" });
    if (d.thinks) {
      const tx = right ? .38 : .62;
      c.add({ id: c.id("bubble"), type: "shape", shape: "circle", x: tx, y: .3, width: .2, height: .34 }, frac(.2), { style: "draw", duration: .6 });
      c.add({ id: c.id("thinks"), type: "text", text: d.thinks, x: tx, y: .3, size: .035, maxW: .14, opacity: .9 }, frac(.3), { style: "type" });
    }
    if (!d.thinks) visualAt(c, "prop", d, duo ? .5 : right ? .4 : .6, .6, .18, frac(.35));
    if (d.poseTo) c.act({ at: frac(.55), do: "pose", target: me, to: d.poseTo });
    if (duo) {
      c.add({ id: c.id("person2"), type: "person", pose: d.other!.pose, facing: "left", x: .75, y: .62, size: .5 }, frac(.3), { style: "draw", duration: .6 });
      if (d.other!.says) c.add({ id: c.id("says2"), type: "shape", shape: "pill", label: d.other!.says, x: .67, y: .17, width: .32, height: .14, tail: "right" }, frac(.5), { style: "pop" });
    }
  },
  diagram(c, d, v) {
    const nodes = d.nodes, ids = new Set(nodes.map(n => n.id));
    const edges = d.edges.filter(e => ids.has(e.from) && ids.has(e.to));
    const top = d.title ? .2 : .1, bottom = .9, n = nodes.length;
    if (d.title) heading(c, "diagram_title", d.title, .11, { size: .086 });
    // A short route can show the objects themselves. Keep the original node
    // and edge IDs so an authored follow-up can still point or send a signal.
    const pictures = nodes.map(nd => nd.icon ?? pictureFor(nd.label));
    const chain = edges.length === n - 1 && nodes.slice(1).every((nd, i) =>
      edges.some(e => e.from === nodes[i].id && e.to === nd.id));
    const route = v === "flow-h" && n <= 3 && chain && nodes.every(nd => !nd.shape && shapeFor(undefined, nd.label) === "rect");
    const illustrated = route && pictures.every(Boolean);
    const place = new Map<string, [number, number]>();
    let w = .16, h = .13, layered: ReturnType<typeof layers> | undefined;
    if (v === "cycle" || v === "hub") {
      const ring = v === "hub" ? nodes.slice(1) : nodes, cy = (top + bottom) / 2;
      if (v === "hub") place.set(nodes[0].id, [.5, cy]);
      ring.forEach((nd, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / ring.length; place.set(nd.id, [.5 + .3 * Math.cos(a), cy + .27 * Math.sin(a)]); });
      w = Math.min(.18, .9 / Math.max(3, ring.length)); h = .13;
    } else if (v === "layers") {
      nodes.forEach((nd, i) => place.set(nd.id, [.5, top + (i + .5) * (bottom - top) / n]));
      w = .56; h = Math.min(.12, (bottom - top) / n * .75);
    } else {
      const L = layered = layers(nodes, edges), vertical = v === "flow-v";
      const across = Math.max(...L.perLayer.values());
      for (const nd of nodes) {
        const [l, i] = L.pos.get(nd.id)!, k = L.perLayer.get(l)!;
        const main = (l + .5) / L.layerCount, cross = (i - (k - 1) / 2) / Math.max(1, across);
        place.set(nd.id, vertical ? [.5 + cross * .7, top + main * (bottom - top)] : [.06 + main * .88, (top + bottom) / 2 + cross * (bottom - top) * .8]);
      }
      w = vertical ? Math.min(.24, .7 / across) : Math.min(.19, .88 / L.layerCount * .68);
      h = vertical ? Math.min(.14, (bottom - top) / L.layerCount * .6) : Math.min(.17, (bottom - top) / across * .55);
    }
    const when = orderedAnchors(c.say, spread(n, d.title ? .1 : 0, .7), nodes.map(nd => nd.at));
    const made = new Map<string, { id: string; i: number }>();
    nodes.forEach((nd, i) => {
      const [x, y] = place.get(nd.id)!;
      if (route) {
        const id = c.id(nd.id);
        const center = d.title ? .49 : .435;
        if (illustrated) {
          c.add({ id, type: "icon", name: pictures[i], illustrated: true, x, y: center, size: n === 2 ? .31 : .235 },
            when[i], { style: "stagger", duration: .83 });
        } else {
          c.add({ id, type: "shape", shape: "circle", label: String(i+1), sheet: i, x, y: center, width: .079, height: .14 },
            when[i], { style: "pop", duration: .53 });
        }
        c.add({ id: c.id(id + "_caption"), type: "text", captionFor: id, text: nd.label + (nd.sub ? "\n" + nd.sub : ""),
          x, y: center + (illustrated ? .265 : .21), size: .057, weight: "bold", maxW: .81 / n, maxH: .2, opacity: 1 },
          when[i], { style: "type", duration: .46 });
        made.set(nd.id, { id, i });
        return;
      }
      made.set(nd.id, { id: c.add({ id: c.id(nd.id), type: "shape", shape: shapeFor(nd.shape, nd.label), label: nd.label, sublabel: nd.sub, sheet: i, x, y, width: w, height: h }, when[i], { style: "pop", duration: .56 }), i });
    });
    const edgeIds = new Map<string, string>();
    for (const e of edges) {
      const a = made.get(e.from)!, b = made.get(e.to)!;
      // Edges that point backwards (or sideways) in a layered layout would overlap forward ones: bend them.
      const back = (v.startsWith("flow") || v === "datapath") && layered!.pos.get(e.to)![0] <= layered!.pos.get(e.from)![0];
      const payload = illustrated && pictureFor(pictures[0]!);
      const id = c.add({ id: c.id(`e_${e.from}_${e.to}`), type: route ? "line" : "arrow", ...(route ? { weight: "hair", payload: payload === "letter" || payload === "file" ? payload : undefined } : {}), from: a.id, to: b.id, label: e.label, route: back || v === "cycle" ? "curve" : v === "datapath" ? "elbow" : "straight", dashed: back || undefined }, when[Math.max(a.i, b.i)], { style: "draw" });
      // Follow the direction of a short process as each connection is drawn.
      if (!d.pulse && edges.length <= 4 && !back && v.startsWith("flow"))
        c.act({ at: when[Math.max(a.i, b.i)], do: "pulse", delay: .42, duration: .7, target: id });
      edgeIds.set(`${e.from}>${e.to}`, id);
    }
    (d.pulse ?? []).map(([f, t]) => edgeIds.get(`${f}>${t}`)).filter(Boolean)
      .forEach((id, i, all) => c.act({ at: frac(.78 + .18 * i / Math.max(1, all.length)), do: "pulse", target: id }));
  },
  level(c,d,v) {
    const id = c.key(c.add({ id:c.id("level"), type:"level", kind:v, x:.5, y:.5, capacity:d.capacity, unit:d.unit, values:d.values },
      "@0", {style:"stagger", duration:.8}));
    c.add({id:c.id("title"),type:"text",text:d.title,x:.30,y:.246,size:.08,maxW:.395,maxH:.19,weight:"bold",opacity:1}, "@0",{style:"type"});
    const cues = orderedAnchors(c.say,spread(d.at.length,.34,.81),d.at);
    cues.forEach((at,i)=>c.act({at,do:"transform",target:id,snap:i+1,duration:1.15,easing:"outExpo"}));
  },
  groups(c,d,v) {
    const [when, answer] = orderedAnchors(c.say,[.32,.74],[d.at,d.answerAt]);
    c.add({ id:c.id("title"), type:"text", x:.5, y:.105, size:.082, text:d.title, weight:"bold", maxW:.89, maxH:.13, opacity:1 }, "@0", {style:"type"});
    const id = c.key(c.add({id:c.id("groups"), type:"groups", count:d.count, groups:d.groups, motif:v, x:.5,y:.5}, "@0", {style:"stagger",duration:.82}));
    c.act({at:when,do:"transform",target:id,snap:1,duration:1.25,easing:"linear"});
    c.add({id:c.id("answer"),type:"text",x:.5,y:.89,size:.089,text:groupAnswer(d.count,d.groups),weight:"bold",maxW:.86,maxH:.12,opacity:1},answer,{style:"type"});
  },
  fraction(c,d,v) {
    const [when, answer] = orderedAnchors(c.say, [.42,.75], [d.at,d.answerAt]);
    c.add({id:c.id("title"),type:"text",text:d.title,x:.07,y:.24,align:"left",weight:"bold",opacity:1,size:.075,maxW:.37,maxH:.22},"@0",{style:"type"});
    const id = c.key(c.add({id:c.id("fraction"),type:"fraction",kind:v,x:.712,y:.5,numerator:d.numerator,denominator:d.denominator,split:d.split},
      d.split ? "@0" : when,{style:"stagger",duration:.9}));
    c.add({id:c.id("amount"),type:"text",text:fractionText(d),x:.255,y:d.split ? .49 : .56,size:.165,maxW:.35,weight:"bold",opacity:1},d.split?"@0":when,{style:"pop"});
    if (d.split) {
      c.act({at:when,do:"transform",target:id,snap:1,duration:.92,easing:"linear"});
      c.add({id:c.id("equal"),type:"text",text:"= "+fractionText(d,true),color:PAPER.accent,x:.255,y:.728,size:.122,
        maxW:.37,weight:"bold",opacity:1},answer,{style:"type"});
    }
  },
  averages(c, d) {
    const { title, label, values, raiseTo, motif } = d;
    c.add({ id: c.id("title"), type: "text", text: title, align: "left", x: .05, y: .122, size: .13, maxH: .17, maxW: .66, opacity: 1, weight: "bold" }, "@0", { style: "type", duration: .63 });
    if (label) c.add({ id: c.id("units"), type: "text", text: label, align: "left", x: .056, y: .257, size: .041, maxW: .34, maxH: .072, opacity: .94 }, "@0");
    const id = c.key(c.add({ id: c.id("sample"), type: "averages", values, raiseTo, motif, x: .5, y: .5 }, "@0", { style: "stagger", duration: 1.05 }));
    const cues = orderedAnchors(c.say, raiseTo === undefined ? [0, .34, .68] : [0, .22, .38, .58, .8], [undefined, d.middleAt, d.meanAt, d.at, d.whyAt]);
    cues.slice(1).forEach((at, i) => c.act({ at, do: "transform", target: id, snap: i + 1, duration: .72 }));
  },
  worked(c, d) {
    const n = d.steps.length;
    const when = orderedAnchors(c.say, spread(n, .08, .72), d.steps.map(step => step.at));
    const row = (i: number) => .55 + (i - (n - 1) / 2) * .235;
    c.add({ id: c.id("question"), type: "text", text: d.title, x: .5, y: .115, size: .086, maxW: .88, maxH: .12, weight: "bold", opacity: 1 }, frac(0));
    const marker = c.key(c.add({ id: c.id("cursor"), type: "shape", shape: "pill", color: PAPER.accent, x: .49, y: row(0), width: .009, height: .115, filled: true }, when[0], { style: "pop" }));
    let last = "";
    d.steps.forEach(({ tex, why }, i) => {
      const at = when[i], y = row(i);
      if (i) {
        c.act({ at, do: "move", target: marker, to: [.49, y], duration: .38 });
        c.act({ at, do: "fade", target: last, to: .76, duration: .35 });
      }
      last = c.add({ id: c.id("step" + i), type: "Math", tex, color: i === n - 1 ? PAPER.accent : PAPER.muted, x: .28, y, size: .076, maxW: .36, maxH: .16 }, at);
      c.add({ id: c.id("reason" + i), type: "text", text: why, x: .53, y, align: "left", size: .049, maxW: .39, maxH: .14, opacity: 1 }, at, { style: "type" });
    });
  },
  math(c, d, v) {
    if (v === "focus") {
      c.add({ id: c.id("eq"), type: "Math", tex: d.steps[0], x: .5, y: .4, size: .1, maxH: .34, maxW: .84 }, frac(0));
      (d.notes ?? []).forEach((nt, i, all) => c.add({ id: c.id(`note${i}`), type: "text", text: nt.text, x: .5 + (i - (all.length - 1) / 2) * .3, y: .7, size: .035, maxW: .26 }, c.anchor(.3 + .5 * i / Math.max(1, all.length), nt.at), { style: "type" }));
      return;
    }
    const n = d.steps.length, when = spread(n, 0, .75), ids: string[] = [];
    d.steps.forEach((tex, i) => {
      ids.push(c.add({ id: c.id(`step${i}`), type: "Math", tex, x: .5, y: .5 + (i - (n - 1) / 2) * .17, size: .065, maxH: .145, maxW: .84 }, frac(when[i])));
      if (i > 0) c.act({ at: frac(when[i]), do: "fade", target: ids[i - 1], to: .35 });
    });
    (d.notes ?? []).slice(0, 1).forEach(nt => c.add({ id: c.id("note"), type: "text", text: nt.text, x: .5, y: .88, size: .035 }, c.anchor(.6, nt.at), { style: "type" }));
  },
  code(c, d) {
    if (d.title) heading(c, "code_title", d.title, .11, { mono: true });
    const id = c.add({ id: c.id("code"), type: "code", lines: d.lines, x: .5, y: .55, width: .76, height: Math.min(.7, .06 + d.lines.length * .075) }, frac(0), { style: "type" });
    const hl = (d.highlight ?? []).filter(([a, b]) => a <= b && b < d.lines.length);
    spread(hl.length, .3, .85).forEach((f, i) => c.act({ at: frac(f), do: "highlight", target: id, range: hl[i] }));
  },
  array(c, d) {
    if (d.label) c.add({ id: c.id(`${d.id}_label`), type: "text", text: d.label, x: .5, y: .19, size: .092, weight: "bold", maxW: .85, maxH: .13, opacity: 1 }, frac(0), { style: "type" });
    const id = c.add({ id: c.id(d.id), type: "Array", init: d.values, heap: d.heap ?? "max", x: .5, y: .55 }, frac(0), { style: "stagger" });
    spread(d.ops.length, .3, .7).forEach((f, i) => c.act({ at: c.anchor(f, d.ops[i].at), do: "op", target: id, op: d.ops[i].op, args: d.ops[i].args }));
  },
  tree(c, d) {
    if (d.label) c.add({ id: c.id(`${d.id}_label`), type: "text", text: d.label, x: .5, y: .1, size: .046, opacity: .75 }, frac(0), { style: "type" });
    const id = c.add({ id: c.id(d.id), type: "Tree", kind: d.kind, init: d.init, x: .5, y: .55 }, frac(0), { style: "stagger" });
    spread(d.ops.length, .3, .7).forEach((f, i) => c.act({ at: c.anchor(f, d.ops[i].at), do: "op", target: id, op: d.ops[i].op, args: d.ops[i].args }));
  },
  chart(c, d, v) {
    if (d.title) c.add({ id: c.id("chart_title"), type: "text", text: d.title, weight: "bold", opacity: 1,
      align: "left", x: .069, y: .114, size: .086, maxW: .86, maxH: .12 }, "@0", { style: "type", duration: .56 });
    const n = d.values.length, phrases = d.at ?? d.labels;
    // Only follow an unambiguous run. Showing all observations is preferable
    // to guessing the order when the speaker is comparing them out of order.
    let end = -1;
    const timed = n > 1 && phrases.length === n && phrases.every(phrase => {
      if (occurrences(c.say, phrase) !== 1) return false;
      const pos = c.say.search(new RegExp("(?<![\\w'])" + esc(phrase) + "(?![\\w'])", "i"));
      if (pos < end) return false;
      end = pos + phrase.length;
      return true;
    });
    const id = c.add({ id: c.id("chart"), type: "chart", kind: v === "line" ? "line" : "bar",
      labels: d.labels, values: d.values, timed, focusIndex: d.highlight !== undefined && d.highlight < n ? d.highlight : undefined,
      x: .515, y: d.title ? .516 : .47, width: .825, height: d.title ? .45 : .56 },
      timed ? phrases[0] : "@0", { style: "stagger", duration: timed ? .62 : 1.25 });
    if (timed) phrases.slice(1).forEach((at, i) => c.act({ at, do: "transform", target: id, snap: i + 2, duration: .72 }));
  },
  figure(c, d) {
    c.add({ id: c.id("figure"), type: "figure", src: d.src, focus: d.focus, x: .5, y: .46, width: .78, height: .7 }, frac(0));
    if (d.caption) {
      c.add({ id: c.id("figure_cap"), type: "text", text: d.caption, x: .5, y: .9, size: .032, opacity: .7 }, frac(.2), { style: "type" });
      leader(c, "figure_lead", [.5, .872], [.51, .83], frac(.2)); // the caption points up at its figure
    }
  },
  gif(c, d, v) {
    // The gif alone: no caption or text beside it (any caption the model sends is ignored).
    const box = v === "center" ? { x: .5, y: .48, width: .6, height: .7 } : { x: .5, y: .5, width: .9, height: .82 };
    c.add({ id: c.id("gif"), type: "gif", query: d.query, ...box }, frac(0));
  },
  callout(c, d, v) {
    // The frame is pushed before the text so it sits behind it (draw order = object order).
    const y = d.sub ? .44 : .5;
    if (v === "box") c.add({ id: c.id("callout_box"), type: "shape", shape: "rect", x: .5, y: d.sub ? .5 : .5, width: .86, height: d.sub ? .48 : .38 }, frac(.25), { style: "draw", duration: .7 });
    c.add({ id: c.id("callout"), type: v === "punch" ? "KineticText" : "text", text: d.text, variant: "punch", weight: "bold", x: .5, y, size: .085, maxW: .76, maxH: .165, opacity: 1 }, frac(0), v === "punch" ? {} : { style: "type" });
    if (v === "underline") c.add({ id: c.id("callout_line"), type: "line", from: [.2, y + .1], to: [.8, y + .1] }, frac(.4), { style: "draw", duration: .5 });
    if (v === "punch") c.act({ at: frac(.3), do: "camera", zoom: 1.08, duration: 2 });
    if (d.sub) c.add({ id: c.id("callout_sub"), type: "text", text: d.sub, x: .5, y: y + .19, size: .044, maxW: .74, maxH: .11, opacity: .65 }, frac(.5), { style: "type" });
  },
  ...VOCAB_EXPAND, ...tCodex.EXPAND, ...tAgy.EXPAND, ...tClaude.EXPAND,
  table(c, d) {
    const cols = d.headers.length, rows = d.rows.map(r => Array.from({ length: cols }, (_, i) => r[i] ?? ""));
    const id = c.add({ id: c.id("table"), type: "table", headers: d.headers, rows, x: .5, y: .5, width: .8, height: Math.min(.75, (rows.length + 1) * .1) }, frac(0), { style: "stagger" });
    const hl = (d.highlightRows ?? []).filter(r => r < rows.length);
    spread(hl.length, .35, .85).forEach((f, i) => c.act({ at: frac(f), do: "highlight", target: id, row: hl[i] }));
  },
};

/** Reading order: elements a template creates on the same narration word enter MOTION.stagger apart (container, heading,
 * picture, detail: the order templates add them), never all at once. The whole cascade stays under MOTION.staggerMax. */
export function staggerCreates(actions: unknown[]) {
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const a of actions as Record<string, unknown>[]) {
    if (a.do !== "create" || a.settled || a.delay !== undefined) continue;
    if ((actions as Record<string, unknown>[]).some(b => b !== a && b.target === a.target && b.at === a.at)) continue; // another action on it on this word: leave its timing alone
    const g = groups.get(String(a.at)) ?? []; g.push(a); groups.set(String(a.at), g);
  }
  for (const g of groups.values()) {
    const step = Math.min(MOTION.stagger, MOTION.staggerMax / Math.max(1, g.length - 1));
    g.forEach((a, i) => { if (i) a.delay = Math.round(i * step * 1000) / 1000; });
  }
}

/** Per-beat customization on top of the template: emphasis marks, energy, texture, accent. */
function decorate(c: C, beat: TemplateBeat, onScreen: string[], prior: unknown[], errors: ExpandError[]) {
  const all = [...prior, ...c.objects] as SceneObject[], live = new Set([...(beat.keep ? onScreen : []), ...c.objects.map(o => o.id)]);
  (beat.emphasis ?? []).forEach((e, i) => {
    const hit = e.target ? all.find(o => live.has(o.id) && (o.id === e.target || o.roleId === e.target))
      : [...all].reverse().find(o => live.has(o.id) && (o.type === "text" || o.type === "KineticText") && o.text.toLowerCase().includes(e.text!.toLowerCase()));
    if (!hit) return errors.push({ path: `beats[${c.b}].emphasis[${i}]`, message: e.target ? `no on-screen object "${e.target}"` : `no on-screen text contains "${e.text}"`, beat: c.b });
    const phrase = e.at ?? e.text, when = phrase && occurrences(c.say, phrase) === 1 ? phrase : frac(.55 + .12 * i);
    c.add({ id: c.id(`mark_${hit.id}`), type: "mark", target: hit.id, text: e.text, mark: e.mark }, when, { style: "draw", duration: e.mark === "circle" ? .6 : .45 });
  });
  if (beat.texture && beat.texture !== "none") {
    const id = c.id("texture");
    c.objects.unshift({ id, type: "texture", pattern: beat.texture } as SceneObject);
    c.actions.unshift({ at: "@0", do: "create", target: id, duration: .3 });
  }
  if (beat.energy) {
    const k = MOTION.energy[beat.energy];
    for (const a of c.actions as Record<string, unknown>[]) if (a.do === "create") a.duration = Math.max(.15, Number(a.duration ?? .4) * k.dur);
    if (beat.energy === "punchy" && !beat.camera) {
      c.act({ at: "@0.1", do: "camera", zoom: k.zoom, duration: .12, easing: "outExpo" });
      c.act({ at: "@0.2", do: "camera", zoom: 1, duration: .35, easing: "inOutQuad" });
    } else if (beat.energy === "calm" && !beat.camera) c.act({ at: "@0.05", do: "camera", zoom: k.zoom, duration: 5, easing: "inOutSine" });
  }
  if (beat.accent) {
    const key = c.objects.find(o => o.id === c.keyId) ?? c.objects.find(o => ["KineticText", "counter"].includes(o.type)) ?? c.objects.find(o => o.type === "text");
    if (key && key.type !== "emoji") (key as { color?: string }).color = ACCENT;
  }
}

const issuePath = (p: PropertyKey[]) => p.map(x => typeof x === "number" ? `[${x}]` : `.${String(x)}`).join("");

/** Template scene -> plain Scene JSON (validate it with validateScene). Errors are per beat so retries can target them. */

function distributeCues(actions: Action[], lines: string[], first: number, deferred: Map<number, Action[]>) {
  const lengths = lines.map(s => s.trim().split(/\s+/).length);
  const count = lengths.reduce((a, b) => a + b, 0);
  const local: Action[] = [];
  for (const a of actions) {
    let i = 0;
    if (a.at.startsWith("@")) {
      let word = Math.min(count - 1, Math.floor(Number(a.at.slice(1)) * count));
      while (i < lengths.length - 1 && word >= lengths[i]) word -= lengths[i++];
      a.at = word === 0 ? "@0" : frac((word + .5) / lengths[i]);
    } else {
      i = lines.findIndex(s => occurrences(s, a.at) === 1);
    }
    if (i <= 0) local.push(a);
    else {
      const group = deferred.get(first + i) ?? [];
      group.push(a);
      deferred.set(first + i, group);
    }
  }
  actions.splice(0, actions.length, ...local);
}

export function expandTemplates(raw: unknown, initial: SceneObject[] = []): { scene: Scene | null; errors: ExpandError[] } {
  const parsed = TemplateScene.safeParse(raw);
  if (!parsed.success) return { scene: null, errors: parsed.error.issues.map(i => ({ path: issuePath(i.path).replace(/^\./, ""), message: i.message, beat: i.path[0] === "beats" && typeof i.path[1] === "number" ? i.path[1] : undefined })) };
  const errors: ExpandError[] = [];
  const ids = new Set(initial.map(o => o.id));
  const objects: unknown[] = [...initial];
  for (const o of parsed.data.objects) { const id = (o as { id?: unknown })?.id; if (typeof id === "string") ids.add(id); objects.push(o); }
  let onScreen = initial.map(o => o.id);
  let cutaway: string | undefined;
  const deferred = new Map<number, Action[]>();
  let presenter: Presenter | undefined;
  const beats = parsed.data.beats.map((beat, b) => {
    // A drawing can span several consecutive sentences. Expand the template once
    // over their shared word sequence, then move its cues back to local time.
    const lines = [beat.say];
    if (beat.template && beat.template !== "gif") {
      for (const line of parsed.data.beats.slice(b + 1)) {
        if (!line.keep || line.actions?.some(a => (a as Action)?.do !== "wait")) break;
        lines.push(line.say);
      }
    }
    const c = ctx(b, lines.join(" "), ids);
    if (b === 0) for (const o of initial) c.act({ at: "@0", do: "create", target: o.id, settled: true });
    if (cutaway) {
      c.act({ at: "@0", do: "fade", target: cutaway, to: 0, duration: .01 });
      cutaway = undefined;
    }
    const raws = (beat.objects ?? []).map(o => { const id = (o as { id?: unknown })?.id; if (typeof id === "string") ids.add(id); return o; });
    let transition = beat.transition;
    if (b > 0 && !beat.keep && beat.template !== "gif" && (beat.template || raws.length)) {
      // A new frame: drop the old one instantly; the transition carries the change.
      for (const id of onScreen) c.act({ at: "@0", do: "fade", target: id, to: 0, duration: .01 });
      c.act({ at: "@0", do: "camera", x: .5, y: .5, zoom: 1, duration: .01 });
      transition ??= "cut";
      onScreen = [];
    }
    if (beat.template) {
      const schema = TEMPLATES[beat.template];
      const data = schema.safeParse(beat.data ?? {});
      if (!data.success) for (const i of data.error.issues) errors.push({ path: `beats[${b}].data${issuePath(i.path)}`, message: `${beat.template}: ${i.message}`, beat: b });
      else {
        const variant = resolveVariant(beat.template, beat.variant, b, beat);
        try { (EXPAND[beat.template] as (c: C, d: unknown, v: string) => void)(c, data.data, variant); }
        catch (e) { errors.push({ path: `beats[${b}].data`, message: `${beat.template}: ${e instanceof Error ? e.message : String(e)}`, beat: b }); }
      }
    }
    if (beat.template === "chart" && beat.tangenter) {
      // Leave a gutter on the presenter's side without shrinking ordinary charts.
      const chart = c.objects.find(o => o.type === "chart");
      if (chart) {
        chart.width = .74;
        chart.x = (presenter?.x ?? 1) < .5 ? .55 : .475;
      }
    }
    if (lines.length > 1) distributeCues(c.actions as Action[], lines, b, deferred);
    c.actions.push(...(deferred.get(b) ?? []));
    staggerCreates(c.actions);
    if (beat.sticker) visualAt(c, "sticker", beat.sticker, .87, .2, .12, c.anchor(.5, beat.sticker.at));
    decorate(c, beat, onScreen, objects, errors);
    const previous = presenter;
    const content = [...(beat.keep ? objects.filter(o => onScreen.includes((o as SceneObject).id) && (o as SceneObject).id !== previous?.id) : []), ...c.objects, ...raws] as SceneObject[];
    presenter = beat.tangenter && beat.template !== "gif" && beat.template !== "figure"
      ? addTangenter(c, beat.tangenter, content, previous) : undefined;
    if (presenter && previous) {
      for (let i = c.actions.length - 1; i >= 0; i--) {
        const a = c.actions[i] as { do?: string; target?: string };
        if (a.do === "fade" && a.target === presenter.id) c.actions.splice(i, 1);
      }
    }
    if (previous && !presenter && !c.actions.some(a => (a as { do?: string; target?: string }).do === "fade" && (a as { target?: string }).target === previous.id))
      c.act({ at: "@0", do: "fade", target: previous.id, to: 0, duration: .15 });
    if (beat.camera === "drift") c.act({ at: "@0.05", do: "camera", zoom: 1.06, duration: 4 });
    if (beat.camera === "zoom") c.act({ at: "@0.4", do: "camera", zoom: 1.15, duration: .8, easing: "outExpo" });
    if (beat.camera === "shake") c.act({ at: "@0.3", do: "camera", shake: .02, duration: .4 });
    objects.push(...c.objects, ...raws);
    if (presenter && previous && !onScreen.includes(presenter.id)) onScreen.push(presenter.id);
    // A GIF is a temporary cutaway. The underlying board survives it unchanged.
    if (beat.template === "gif") cutaway = c.objects.find(o => o.type === "gif")?.id;
    onScreen.push(...c.objects.filter(o => o.type !== "gif").map(o => o.id), ...raws.map(o => String((o as { id?: unknown }).id)));
    const authored = (beat.actions ?? []).map(a => {
      const target = (a as Action)?.target;
      if (!beat.keep || typeof target !== "string") return a;
      const ref = parseTarget(target);
      if (!ref || onScreen.includes(ref.id)) return a;
      const current = (objects as SceneObject[]).find(o => o?.roleId === ref.id && onScreen.includes(o.id));
      return current ? { ...(a as Action), target: current.id + target.slice(ref.id.length) } : a;
    });
    // The writer knows only the named stops. Keep their attached captions
    // and links together when tracing a shortcut, including after a chunk cut.
    if (beat.keep) {
      const fades = authored.filter((a): a is Extract<Action, {do:"fade"}> => (a as Action)?.do === "fade");
      const live = (objects as SceneObject[]).filter(o => onScreen.includes(o.id));
      for (const action of fades) {
        const id = action.target;
        if (!id || !live.some(o => o.type === "text" && o.captionFor === id)) continue;
        for (const o of live) {
          const attached = (o.type === "text" && o.captionFor === id) || (o.type === "line" && (o.from === id || o.to === id));
          if (attached && !fades.some(a => a.at === action.at && a.target === o.id)) {
            const fade = { ...action, target: o.id };
            fades.push(fade);
            c.act(fade);
          }
        }
      }
    }
    return { say: beat.say, actions: [...c.actions, ...authored], cite: beat.cite, transition };
  });
  if (errors.length) return { scene: null, errors };
  return { scene: { scene: parsed.data.scene ?? "scene", objects: objects as SceneObject[], beats: beats as Scene["beats"] }, errors };
}

// Exported for prompts: compact per-template slot reference.
export const TEMPLATE_GUIDE = `Templates (beat.template + beat.variant + beat.data). Text is SHORT labels (<= 6 words). icon = a concrete noun, emoji = one emoji. Items/nodes/notes/ops may carry "at": an exact phrase from say that times the reveal.
- title {text, kicker?, icon?|emoji?} variants slam|punch|words|stack. Hooks, section openers, big reveals.
- stat {value, suffix?, label, at?, share?, remainderAt?} center|side. share:true only for a whole % of a total.
- versus {left:{title, at?, icon?, points?:[<=3]}, right:{...}} split|cards. Comparisons, trade-offs, before/after.
- list {title?, items:[{text, icon?|emoji?, at?}] 2-5} column|grid|steps. Properties, causes, ordered steps.
- character {pose, poseTo?, says?, thinks?, icon?|emoji?, other?:{pose, says?}} left|right|duo. Poses: ${Pose.options.join(", ")}. A stick figure reacting, asking, explaining; duo = a dialogue.
- diagram {title?, nodes:[{id,label,icon?,shape?,sub?,at?}] 2-8, edges:[{from,to,label?}], pulse?:[[from,to]]} flow-h|flow-v|cycle|hub|datapath|layers. Flowcharts (shape: decision|terminal|io|database|rect), processes, cycles, architecture (datapath: ALU/MUX/register/memory blocks with signals pulsing along wires), layered stacks.
- level {title,capacity,unit,values:2-5,at:[cue per change]} water|battery.
- groups {title,count:2-30,groups:2-6,at?,answerAt?} counters|coins|people|tickets|books. Integer division.
- fraction {title,numerator,denominator,split?,at?,answerAt?} wheel|strip. Split each piece equally.
- averages {title,values:3-7 integers,label?,raiseTo?,at?,motif?} mean & median. Optionally raise maximum at phrase at. Bags for deliveries, cards otherwise.
- worked {title, steps:[{tex,why,at?}] 2-3}. Pair each equation with the reason for the change. Keep exact values here while the voice explains why.
- math {steps:[latex] 1-4, notes?:[{text, at?}]} derive|focus. Equations; derive shows each step.
- code {title?, lines:[...] <=14, highlight?:[[startLine,endLine]]} walk.
- array {id?, label?, values:[...], heap?:"max"|"min", ops?:[{op,args,at?}]} ops: swap[i,j], compare[i,j], set[i,v], siftDown[i], siftUp[i] (computed for real).
- tree {id?, label?, kind, init, ops?:[{op,args,at?}]} computed tree ops (kinds/ops below).
- chart {title?,labels,values,highlight?:index,at?:phrases[]} bars|line. One phrase per observation.
- figure {src, caption?, focus?:[[l,t,r,b]]} kenburns. Only with a listed figure src.
- gif {query} full|center. Analogies, reactions or a short breather after a dense idea. Use 2-4 searchable words. The drawing resumes on keep.
- callout {text, sub?} underline|box|punch. The key idea, the takeaway, "here's the catch".
- table {headers, rows, highlightRows?}.
${VOCAB_GUIDE}${HUMAN.map(h => h.GUIDE ? `\n${h.GUIDE}` : "").join("")}
Optional emphasis:[{text|target, mark:"underline"|"circle"|"strike"|"marker", at?}] once on an existing label. For keep actions use diagram node ids, edges e_<from>_<to>, array/tree ids, worked step0/step1/step2.`;
