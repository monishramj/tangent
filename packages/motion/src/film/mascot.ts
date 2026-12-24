/**
 * The Tangenter, drawn: every shape is an inked outline computed from a pose, so any state eases into any other.
 * Units are his own 150x200 box, feet on y=198. Limbs are two bones of fixed length; nothing is ever stretched.
 */
export type XY = [number, number];
/** `ink` sits on his face, `gap` is a line of background that keeps a limb readable in front of him. */
export type Tone = "white" | "grey" | "ink" | "gap" | "accent";
export type Shape = { points: XY[]; tone: Tone; opacity?: number };

const D = Math.PI / 180, TAU = Math.PI * 2;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const cl = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (k: number) => k * k * (3 - 2 * k);
const steps = (n: number) => Array.from({ length: n + 1 }, (_, i) => i / n);

export type Eye = {
  /** half width and height */ w: number; h: number; dx: number; dy: number;
  /** degrees the eye leans: + towards each other at the top (sad) */ lean: number;
  /** 1 = a closed line, bent up (+) or down (-) by `bend` */ shut: number; bend: number;
  /** 1 = squeezed into > < */ squeeze: number;
};
export type Mouth = { x: number; y: number; w: number; bend: number; open: number; drop: number; wave: number; tilt: number; round: number };
export type Face = { x: number; y: number; eyeF: Eye; eyeB: Eye; mouth: Mouth };
/** Angles in degrees from hanging down; + swings away from the body. */
export type Arm = { up: number; fore: number };
export type Foot = { x: number; y: number };
export type Pose = {
  x: number; y: number; hip: number; lean: number; shrug: number;
  head: { x: number; y: number; turn: number; squash: number };
  face: Face; armF: Arm; armB: Arm; footF: Foot; footB: Foot;
  /** 0..1 how far the pointing stick is out, and its angle (0 = right, - = up) */ stick: number; aim: number;
};
type Deep<T> = { [K in keyof T]?: T[K] extends number ? number : Deep<T[K]> };
type Tree = { [key: string]: number | Tree };

export const BONE = { arm: 21, fore: 20, thigh: 19.5, shin: 19.5 };
const NECK = 112, SHOULDER = 124, HEAD: XY = [75, 58];

function over<T>(base: T, change: Deep<T>): T {
  const out = { ...base } as Tree;
  for (const [key, value] of Object.entries(change as Tree)) out[key] = typeof value === "number" ? value : over(out[key] as Tree, value);
  return out as T;
}
/** Everything in a pose is a number, so two poses blend part by part. */
export function blend<T>(a: T, b: T, k: number): T {
  if (k <= 0) return a;
  if (k === 1) return b;
  const from = a as Tree, to = b as Tree, out: Tree = {};
  for (const key in to) out[key] = typeof to[key] === "number" ? mix(from[key] as number, to[key] as number, k) : blend(from[key] as Tree, to[key] as Tree, k);
  return out as T;
}

// ---- lines

/** An ink line: thin at both ends, fuller in the middle, like a brush stroke. `widths` are half widths. */
function stroke(line: XY[], widths: (k: number) => number): XY[] {
  const left: XY[] = [], right: XY[] = [], n = line.length - 1;
  line.forEach(([x, y], i) => {
    const [ax, ay] = line[Math.max(0, i - 1)], [bx, by] = line[Math.min(n, i + 1)], l = Math.hypot(bx - ax, by - ay) || 1, w = widths(i / n);
    left.push([x - (by - ay) / l * w, y + (bx - ax) / l * w]);
    right.push([x + (by - ay) / l * w, y - (bx - ax) / l * w]);
  });
  const cap = (at: XY, from: XY): XY[] => {
    const a = Math.atan2(from[1] - at[1], from[0] - at[0]), r = Math.hypot(from[0] - at[0], from[1] - at[1]);
    return [.25, .5, .75].map(k => [at[0] + Math.cos(a - Math.PI * k) * r, at[1] + Math.sin(a - Math.PI * k) * r]);
  };
  return [...left, ...cap(line[n], left[n]), ...right.reverse(), ...cap(line[0], right[n])];
}
/** A closed curve through a few drawn points. */
function closed(points: XY[], per = 6): XY[] {
  const n = points.length;
  return points.flatMap((p1, i) => {
    const p0 = points[(i + n - 1) % n], p2 = points[(i + 1) % n], p3 = points[(i + 2) % n];
    return steps(per).slice(0, -1).map(t => [0, 1].map(j => .5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t * t * t)) as XY);
  });
}
const place = (points: XY[], x: number, y: number, turn = 0, s = 1): XY[] => {
  const c = Math.cos(turn * D) * s, i = Math.sin(turn * D) * s;
  return points.map(([a, b]) => [x + a * c - b * i, y + a * i + b * c]);
};

// ---- looks: a circle, two eyes, a small smile. What differs is the line of the limbs and the eyes.

export type Look = {
  eye: { w: number; h: number; gap: number; y: number; shine: number }; mouth: { y: number; s: number; ink: number };
  /** half width of arms and legs, of the body, radius of the round ends (0 = just the line), and whether a limb is one curve without a joint */
  limb: number; body: number; ends: number; noodle: boolean;
};
const EYES = { w: 7.2, h: 11.6, gap: 21, y: 8, shine: 0 }, SMILE = { y: 29, s: 1, ink: 2.2 };
export const LOOKS = {
  bendy: { eye: EYES, mouth: SMILE, limb: 5.4, body: 7, ends: 0, noodle: false },
  noodle: { eye: EYES, mouth: SMILE, limb: 4.6, body: 6.2, ends: 0, noodle: true },
  round: { eye: { ...EYES, shine: 1 }, mouth: SMILE, limb: 4.2, body: 6.6, ends: 7, noodle: false },
  slim: { eye: { w: 5.8, h: 6.6, gap: 22, y: 8, shine: 0 }, mouth: { y: 25, s: 1.1, ink: 2 }, limb: 3.2, body: 4, ends: 0, noodle: true },
} satisfies Record<string, Look>;
export type LookName = keyof typeof LOOKS;
const RADIUS = 56, CIRCLE: XY[] = steps(48).slice(0, -1).map(k => [Math.cos(k * TAU) * RADIUS, Math.sin(k * TAU) * RADIUS - 3]);

// ---- face

const RING = 27;
/** `ring` 0..1 turns a feature into a piece of a turning ring: his loading face. */
type Ring = { k: number; at: number; span: number };
/** The feature first gathers into a dot where it is, then runs out to the ring and stretches along it. */
function toRing(at: number[][], cx: number, cy: number, ring: Ring): number[][] {
  const dot = smooth(cl(ring.k / .4)), run = smooth(cl((ring.k - .35) / .65)), n = at.length - 1, c = Math.cos(ring.at), i = Math.sin(ring.at);
  return at.map((p, j) => {
    const u = -Math.cos(Math.PI * j / n), w = Math.sin(Math.PI * j / n);
    if (!run) return [cx + u * 4.8, cy, 0, w * 4.8].map((v, m) => mix(p[m], v, dot));
    const a = ring.at + u * ring.span / 2 * run, half = mix(4.8, 3.9, run) * w ** mix(1, .45, run), slide = u * 4.8 * (1 - run * .4);
    return [mix(cx, c * RING, run) + (Math.cos(a) - c) * RING - i * slide, mix(cy, i * RING, run) + (Math.sin(a) - i) * RING + c * slide, -Math.cos(a) * half, -Math.sin(a) * half];
  });
}

function eye(e: Eye, look: Look, side: 1 | -1, cx: number, cy: number, ring?: Ring): Shape[] {
  const w = look.eye.w * e.w, h = look.eye.h * e.h, line = look.mouth.ink, wide = 8, lean = side * e.lean * D, c = Math.cos(lean), i = Math.sin(lean);
  // Centre and half-thickness at each place along the eye; its three forms (open, a closed line, squeezed) are blended there.
  let at = steps(20).map(k => {
    const u = -Math.cos(Math.PI * k), s = Math.sin(Math.PI * k), taper = line * s ** .35;
    const open = [w * u * c, w * u * i, -h * s * i, h * s * c], arc = [wide * u, -e.bend * (1 - u * u) + e.bend * .4, 0, taper];
    const half = 1 - Math.sqrt(u * u + .012) * 2, nx = 7.5, ny = wide * 2 * Math.sign(u) * cl(Math.abs(u) * 6), l = Math.hypot(nx, ny);
    const fold = [-side * wide * half * .85, u * 7.6, nx / l * taper, -side * ny / l * taper];
    return open.map((o, n) => mix(mix(o, arc[n], e.shut), fold[n], e.squeeze));
  }).map(([x, y, ox, oy]) => [x + cx, y + cy, ox, oy]);
  if (ring?.k) at = toRing(at, cx, cy, ring);
  const shapes: Shape[] = [{ tone: "ink", points: [...at.map(([x, y, ox, oy]) => [x - ox, y - oy] as XY), ...at.reverse().map(([x, y, ox, oy]) => [x + ox, y + oy] as XY)] }];
  const r = 2.7 * look.eye.shine * (1 - e.shut) * (1 - e.squeeze) * (1 - cl((ring?.k ?? 0) * 4));
  if (r > .3) shapes.push({ tone: "white", points: dot(cx + w * .25, cy - h * .42, r) });
  return shapes;
}
const dot = (x: number, y: number, r: number): XY[] => steps(16).slice(0, -1).map(k => [x + Math.cos(k * TAU) * r, y + Math.sin(k * TAU) * r]);
function mouth(m: Mouth, look: Look, ring?: Ring): Shape[] {
  const s = look.mouth.s, y0 = look.mouth.y + m.y;
  let at = steps(24).map(k => {
    const u = -Math.cos(Math.PI * k), edge = Math.sin(Math.PI * k), t = look.mouth.ink * edge ** .35, o = m.open * s * edge ** mix(1.5, 1, m.round);
    const c = y0 + m.bend * s * (.5 - u * u) + Math.sin(u * Math.PI * 2) * m.wave + m.tilt * u, top = c - t - o * (1 - m.drop), bottom = c + t + o * (1 + m.drop);
    return [m.x + m.w * s * u, (top + bottom) / 2, 0, (bottom - top) / 2];
  });
  if (ring?.k) at = toRing(at, m.x, y0, ring);
  return [{ tone: "ink", points: [...at.map(([x, y, ox, oy]) => [x - ox, y - oy] as XY), ...at.reverse().map(([x, y, ox, oy]) => [x + ox, y + oy] as XY)] }];
}
export type Loading = { ring?: number; spin?: number; dots?: number; time?: number };
/** His head alone, around 0,0. `load` turns the face into a loading face. */
export function drawHead(face: Face, look: Look, load: Loading = {}): Shape[] {
  const { eye: e } = look, ring = (i: number): Ring | undefined => load.ring ? { k: load.ring, at: (load.spin ?? 0) - Math.PI / 2 + [2, 0, 1][i] * TAU / 3 + .9, span: 1.35 } : undefined;
  const far = -e.gap + 9 + face.x, near = e.gap + 9 + face.x, y = e.y + face.y;
  const shapes: Shape[] = [{ points: CIRCLE, tone: "white" }];
  shapes.push(...eye(face.eyeB, look, -1, far + face.eyeB.dx, y + face.eyeB.dy, ring(0)), ...eye(face.eyeF, look, 1, near + face.eyeF.dx, y + face.eyeF.dy, ring(1)));
  const m = { ...face.mouth, x: face.mouth.x + 9 + face.x * 1.05, y: face.mouth.y + face.y };
  if (load.dots) {
    const t = load.time ?? 0;
    for (const i of [0, 1, 2]) {
      const hop = Math.max(0, Math.sin((t * 1.15 - i * .16) * TAU)) ** 1.5;
      shapes.push({ tone: "ink", points: dot(m.x + (i - 1) * 11, look.mouth.y + m.y - hop * 7, 3.4) });
    }
  } else shapes.push(...mouth(m, look, ring(2)));
  return shapes;
}

// ---- body

type Joints = { a: XY; b: XY; c: XY };
/** From hanging angles to the elbow and the hand. */
export function armJoints(pose: Pose, front: boolean): Joints {
  const arm = front ? pose.armF : pose.armB, side = front ? 1 : -1, lean = pose.lean;
  const a = turnAt([75 + side * 6.5, SHOULDER - pose.shrug], pose, lean), b: XY = [a[0] + side * Math.sin(arm.up * D) * BONE.arm, a[1] + Math.cos(arm.up * D) * BONE.arm];
  return { a, b, c: [b[0] + side * Math.sin(arm.fore * D) * BONE.fore, b[1] + Math.cos(arm.fore * D) * BONE.fore] };
}
function turnAt([x, y]: XY, pose: Pose, lean: number): XY {
  const c = Math.cos(lean * D), s = Math.sin(lean * D), hx = 75, hy = 158;
  return [hx + (x - hx) * c - (y - hy) * s + pose.x, pose.hip + (x - hx) * s + (y - hy) * c + pose.y];
}
/** Hip to ankle with a knee that bends forward. A foot out of reach pulls the leg straight, never longer. */
export function legJoints(pose: Pose, front: boolean): Joints {
  const foot = front ? pose.footF : pose.footB, a: XY = [75 + (front ? 4.5 : -4.5) + pose.x, pose.hip - 1 + pose.y];
  const dx = foot.x - a[0], dy = foot.y - a[1], full = BONE.thigh + BONE.shin, l = Math.hypot(dx, dy) || 1, r = Math.min(l, full - .05), ux = dx / l, uy = dy / l;
  const along = r / 2, out = Math.sqrt(Math.max(0, BONE.thigh ** 2 - along ** 2));
  return { a, b: [a[0] + ux * along + uy * out, a[1] + uy * along - ux * out], c: [a[0] + ux * r, a[1] + uy * r] };
}
/** The limb as a line: bent softly at the joint, or (`noodle`) one curve from end to end, just as long. */
function limb({ a, b, c }: Joints, noodle: boolean, from = 0): XY[] {
  const near = (p: XY, q: XY, k: number): XY => [mix(p[0], q[0], k), mix(p[1], q[1], k)];
  let line: XY[];
  if (noodle) {
    const middle = near(a, c, .5), full = Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.hypot(c[0] - b[0], c[1] - b[1]);
    const curve = (k: number) => { const pull = near(middle, b, k); return steps(14).map(t => near(near(a, pull, t), near(pull, c, t), t)); };
    const long = (l: XY[]) => l.reduce((sum, p, i) => i ? sum + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0, 0);
    let lo = 1, hi = 2.6;
    for (let i = 0; i < 7; i++) { const k = (lo + hi) / 2; if (long(curve(k)) < full) lo = k; else hi = k; }
    line = curve(lo);
  } else {
    const p = near(a, b, .45), q = near(b, c, .55);
    line = [a, near(a, p, .5), ...steps(8).map(k => near(near(p, b, k), near(b, q, k), k)), near(q, c, .5), c];
  }
  return line.slice(Math.floor(from * line.length));
}
/** A glove with one finger out, as one plain shape pointing right. */
const GLOVE = closed([[-9, -6], [-2, -9.4], [3, -16], [8.4, -17], [9.6, -12], [8, -8.4], [24, -7.8], [28, -4.2], [24, -.8], [14.5, -.2], [14.8, 5], [11, 9.6], [2, 11.2], [-7, 8.6], [-10.5, 2]], 4);
export const STICK = 46;

export function drawMascot(pose: Pose, look: Look = LOOK, load?: Loading): Shape[] {
  const shapes: Shape[] = [], w = look.limb;
  const line = (j: Joints, front: boolean, gapFrom: number) => {
    const tone: Tone = front ? "white" : "grey";
    if (gapFrom < 1) shapes.push({ tone: "gap", points: stroke(limb(j, look.noodle, gapFrom), () => w + 2.6) });
    if (gapFrom < 1 && look.ends) shapes.push({ tone: "gap", points: dot(...j.c, look.ends + 2.6) });
    shapes.push({ tone, points: stroke(limb(j, look.noodle), () => w) });
    if (look.ends) shapes.push({ tone, points: dot(...j.c, look.ends) });
  };
  // Arms that come near his face go in front of it, with a dark edge so they can be seen there.
  const high = (arm: Arm) => arm.up > 70 || Math.cos(arm.fore * D) < -.3;
  const arm = (front: boolean) => {
    const j = armJoints(pose, front);
    if (front && pose.stick > .02) shapes.push(...pointer(j.c, pose, w));
    line(j, front, high(front ? pose.armF : pose.armB) ? .45 : front && pose.stick < .02 ? .6 : 1);
  };
  line(legJoints(pose, false), false, 1);
  if (!high(pose.armB)) arm(false);
  line(legJoints(pose, true), true, 1);
  const neck = turnAt([75, NECK - 8], pose, pose.lean), hip: XY = [75 + pose.x, pose.hip + pose.y - 1];
  shapes.push({ tone: "white", points: stroke([neck, [mix(neck[0], hip[0], .5) + pose.lean * .1, mix(neck[1], hip[1], .5)], hip], () => look.body) });
  const at = turnAt([HEAD[0] + pose.head.x, HEAD[1] + pose.head.y + 50], pose, pose.lean), q = pose.head.squash;
  // The head turns around the neck and keeps its volume when it squashes.
  for (const s of drawHead(pose.face, look, load)) shapes.push({ ...s, points: place(s.points.map(([x, y]) => [x * (1 + q), (y - 50) * (1 - q)]), at[0], at[1], pose.head.turn + pose.lean * .5) });
  if (high(pose.armB)) arm(false);
  arm(true);
  return shapes;
}
function pointer(at: XY, pose: Pose, w: number): Shape[] {
  const out = smooth(cl(pose.stick)), c = Math.cos(pose.aim * D), s = Math.sin(pose.aim * D), far: XY = [at[0] + c * STICK * out, at[1] + s * STICK * out];
  const glove = place(GLOVE, far[0] + c * 9 * out, far[1] + s * 9 * out, pose.aim, .95 * out);
  return [{ tone: "grey", points: stroke([[at[0] - c * 13 * out, at[1] - s * 13 * out], far], () => w * .5) }, { tone: "white", points: glove }];
}

// ---- how he acts

const EYE: Eye = { w: 1, h: 1, dx: 0, dy: 0, lean: 0, shut: 0, bend: 5, squeeze: 0 };
const ARM: Arm = { up: 36, fore: 20 };
export const REST: Pose = {
  x: 0, y: 0, hip: 155.5, lean: 0, shrug: 0, head: { x: 0, y: 0, turn: 0, squash: 0 },
  face: { x: 0, y: 0, eyeF: EYE, eyeB: EYE, mouth: { x: 0, y: 0, w: 8.5, bend: 5, open: 0, drop: 1, wave: 0, tilt: 0, round: 0 } },
  armF: ARM, armB: ARM, footF: { x: 87, y: 192.5 }, footB: { x: 62, y: 192.5 }, stick: 0, aim: -24,
};
const both = (change: Deep<Eye>) => ({ eyeF: change, eyeB: change });
const wave = (t: number, hz: number, shift = 0) => Math.sin((t * hz + shift) * TAU);

/** How far one full cycle of steps carries him, in his own units: his feet stay where they land. `run` 0 = a walk, 1 = a run. */
export const stride = (run: number) => 2 * mix(14, 17, run) / mix(.5, .34, run);
export function walk(phase: number, run = 0): Pose {
  const half = mix(14, 17, run), down = mix(.5, .34, run), ground = 192.5;
  const step = (p: number): Foot => {
    p = ((p % 1) + 1) % 1;
    if (p < down) { const k = p / down; return { x: 75 + half - 2 * half * k, y: ground - 3.5 * smooth(cl((k - .75) / .25)) }; }
    const k = (p - down) / (1 - down), e = smooth(k);
    return { x: 75 - half + 2 * half * e, y: ground - 3.5 * (1 - k) - mix(10, 16, run) * Math.sin(Math.PI * k) };
  };
  const swing = Math.cos(phase * TAU) * mix(21, 34, run), bob = Math.cos(phase * 2 * TAU), bent = run * 62;
  return over(REST, { hip: mix(156.8, 156, run) + bob * mix(1.6, 2.6, run), lean: mix(4, 10, run), head: { turn: -2 - run * 5 + Math.sin(phase * TAU) * 1.6, squash: bob * .008, y: Math.cos(phase * 2 * TAU - .7) * .9 }, footF: step(phase), footB: step(phase + .5),
    armF: { up: 6 - swing, fore: 24 + bent - swing * 1.15 }, armB: { up: 6 - swing, fore: -14 - bent - swing * 1.15 } });
}
export const STATES = {
  idle: t => over(REST, { hip: 155.5 + wave(t, .4) * .7, head: { turn: wave(t, .16) * 1.8, y: wave(t, .4, -.1) * .8 }, armF: { up: 36 + wave(t, .4, .2) * 3 }, armB: { up: 36 + wave(t, .4, .3) * 3 } }),
  happy: t => { const hop = Math.abs(wave(t, .8)); return over(REST, { y: -hop * 5, head: { turn: wave(t, .8) * 4, squash: .035 - hop * .05 }, footF: { y: 192.5 - hop * 5 }, footB: { y: 192.5 - hop * 5 },
    face: { ...both({ shut: 1, bend: 8 }), mouth: { w: 12, bend: 4, open: 5.5, round: .3 } }, armF: { up: 46 + hop * 14, fore: 74 + hop * 18 }, armB: { up: 46 + hop * 14, fore: 74 + hop * 18 } }); },
  sad: t => over(REST, { hip: 158, lean: 3, shrug: -3, head: { turn: 7 + wave(t, .22) * 1.5, y: 4, x: 3 }, armF: { up: 7 + wave(t, .22) * 2, fore: 2 }, armB: { up: 5, fore: 0 },
    face: { y: 4, ...both({ lean: 20, h: .82, dy: 2.5 }), mouth: { w: 7, bend: -6, y: 1 + wave(t, .22) * .5, wave: .4 } } }),
  shock: t => over(REST, { hip: 154.5, shrug: 3, y: -Math.max(0, 1 - t * 4) * 6, x: wave(t, 9) * .7, head: { y: -4, squash: -.035 }, footF: { x: 88 }, footB: { x: 60 },
    face: { y: -3, ...both({ w: 1.1, h: 1.22 }), mouth: { w: 6.2, bend: 0, open: 7.6, drop: .15, round: 1, y: 3 } },
    armF: { up: 108, fore: 134 + wave(t, 9, .3) * 4 }, armB: { up: 108, fore: 134 + wave(t, 9, .1) * 4 } }),
  wince: t => over(REST, { hip: 159, lean: -8, shrug: 5, x: wave(t, 7) * .6, head: { turn: -5, y: 3, squash: .02 }, footF: { x: 86 }, footB: { x: 60 },
    face: { x: -3, ...both({ squeeze: 1 }), mouth: { w: 9, bend: -1, wave: 1.7 } },
    armF: { up: 74, fore: 172 }, armB: { up: 58, fore: 20 } }),
  think: t => over(REST, { lean: -1, head: { turn: -5 + wave(t, .25) * 1.6, x: -1 }, face: { x: 1, y: -2, ...both({ dx: 2.5, dy: -4.5 }), mouth: { x: 4, w: 6, bend: -1, tilt: -2.2 } },
    armF: { up: 58, fore: 196 + wave(t, .9) * 4 }, armB: { up: 40, fore: -66 } }),
  proud: t => { const k = wave(t, .7); return over(REST, { hip: 155, lean: -3, head: { turn: -5 + k * 1.5, squash: k * .008 }, footF: { x: 88 }, footB: { x: 61 }, face: { y: -2, ...both({ shut: 1, bend: 6 }), mouth: { w: 11, bend: 8 } },
    armF: { up: 62, fore: -46 }, armB: { up: 62, fore: -46 } }); },
  cheer: t => { const hop = Math.abs(wave(t, 1.1)); return over(REST, { y: -hop * 13, head: { squash: .05 - hop * .08, turn: wave(t, .55) * 4 }, footF: { x: 87, y: 192.5 - hop * 15 }, footB: { x: 61, y: 192.5 - hop * 11 },
    face: { ...both({ shut: 1, bend: 9 }), mouth: { w: 13, bend: 2, open: 9, round: .5, y: -1 } }, armF: { up: 100 + hop * 14, fore: 118 + hop * 16 }, armB: { up: 100 + hop * 14, fore: 118 + hop * 16 } }); },
  /** Something rests on his head: arms out like on a tightrope, tipping to keep it level. */
  carry: t => { const tip = wave(t, .45) + wave(t, .8, .2) * .35; return over(REST, { hip: 157 + wave(t, .9) * .6, lean: tip * 1.6, head: { turn: -tip * 1.6 }, footF: { x: 87 }, footB: { x: 62 }, face: { y: -3, ...both({ dy: -4 }), mouth: { w: 6, bend: 2.5 } },
    armF: { up: 84 + tip * 13, fore: 100 + tip * 16 }, armB: { up: 84 - tip * 13, fore: 100 - tip * 16 } }); },
  point: t => { const tap = Math.max(0, wave(t, .9)) ** 3; return over(REST, { lean: 2, head: { turn: 2, x: 1 }, face: { x: 4, ...both({ dx: 2, dy: 1 }), mouth: { w: 9, bend: 6 } },
    armF: { up: 66, fore: 102 }, armB: { up: 56, fore: -56 }, stick: 1, aim: -30 + tap * 8 }); },
  sit: t => over(REST, { hip: 190, y: 0, lean: wave(t, .2) * 2, head: { turn: wave(t, .2, -.1) * 3, y: wave(t, .4) * .6 }, footF: { x: 90 + wave(t, .55) * 5, y: 222 + wave(t, .55) * 2 }, footB: { x: 68 - wave(t, .55) * 5, y: 222 - wave(t, .55) * 2 },
    armF: { up: 30, fore: 34 }, armB: { up: 30, fore: 34 } }),
  walk: t => walk(t * 1.35),
  /** Pressed down by something heavy: knees deep, both hands bracing. */
  flat: t => over(REST, { hip: 177, x: wave(t, 6) * .5, head: { y: 5, squash: .05 }, footF: { x: 92 }, footB: { x: 57 }, face: { y: 3, ...both({ squeeze: 1 }), mouth: { w: 9, bend: -1, wave: 1.7 } },
    armF: { up: 104, fore: 150 }, armB: { up: 104, fore: 150 } }),
  /** In the air. */
  leap: t => over(REST, { hip: 156, head: { turn: -3 + wave(t, 1) }, footF: { x: 90, y: 182 }, footB: { x: 62, y: 187 }, face: { mouth: { w: 9, bend: 3, open: 4, round: .5 } }, armF: { up: 82, fore: 118 }, armB: { up: 82, fore: 118 } }),
} satisfies Record<string, (time: number) => Pose>;
export type State = keyof typeof STATES;

/** A blink closes and opens the eyes for a sixth of a second, now and then twice. */
export function blink(pose: Pose, time: number, seed = 0): Pose {
  const at = (time + seed) % 3.7, k = Math.max(1 - Math.abs(at - 3.2) / .085, seed % 2 < 1 ? 1 - Math.abs(at - 3.44) / .085 : 0);
  return k <= 0 ? pose : shutEyes(pose, smooth(cl(k * 1.5)));
}
function shutEyes(pose: Pose, k: number): Pose {
  const close = (e: Eye): Eye => e.shut > .5 || e.squeeze > .5 ? e : { ...e, shut: Math.max(e.shut, k), bend: mix(e.bend, -2.5, k) };
  return { ...pose, face: { ...pose.face, eyeF: close(pose.face.eyeF), eyeB: close(pose.face.eyeB) } };
}
/** Eyes change shape while they are shut, as in a real blink, so no half-made eye is ever seen. */
function faceChange(from: Face, to: Face, k: number): Face {
  const eye = (a: Eye, b: Eye): Eye => {
    if ((a.shut > .9 && b.shut > .9) || (a.squeeze > .9 && b.squeeze > .9)) return blend(a, b, k);
    const shut: Eye = { ...EYE, dx: mix(a.dx, b.dx, .5), dy: mix(a.dy, b.dy, .5) + 1, shut: 1, bend: -1.5 };
    return k < .5 ? blend(a, shut, smooth(k * 2)) : blend(shut, b, smooth(k * 2 - 1));
  };
  return { ...blend(from, to, k), eyeF: eye(from.eyeF, to.eyeF), eyeB: eye(from.eyeB, to.eyeB) };
}
/** From one state to another in `k` 0..1: the body leads, the arms follow, the face changes behind a blink. */
export function change(from: Pose, to: Pose, k: number): Pose {
  if (k >= 1) return to;
  const body = smooth(cl(k * 1.15)), late = cl((k - .08) / .92), settle = 1 + 2.2 * (late - 1) ** 3 + 1.2 * (late - 1) ** 2, face = smooth(cl((k - .15) / .5));
  const pose = blend(from, to, body);
  pose.armF = blend(from.armF, to.armF, settle); pose.armB = blend(from.armB, to.armB, settle); pose.face = faceChange(from.face, to.face, face);
  pose.head = { ...pose.head, squash: pose.head.squash + Math.sin(Math.PI * cl(k * 1.6)) * .03, y: pose.head.y + Math.sin(Math.PI * cl(k * 1.6)) * 2 };
  return pose;
}

// ---- acting in a film

export type Acting = {
  time: number; seed?: number;
  /** Moods so far, oldest first. */ moods: { name: string; at: number }[];
  /** `far`: ground covered since `at`, in his own units (- = to the left); `total` over `lasts` seconds. */ walk?: { at: number; lasts: number; far: number; total: number };
  leap?: { at: number; lasts: number };
  /** Direction of what he looks at (-1..1 each) and how far his eyes have got there. */ look?: { x: number; y: number; k: number };
};
const CHANGE = .45;
function mood(name: string, since: number, time: number): Pose {
  const state = Object.prototype.hasOwnProperty.call(STATES, name) ? STATES[name as State] : STATES.idle;
  // A burst of joy settles into standing there pleased; other moods last until the next one.
  const joy = name === "happy" || name === "cheer" ? cl((since - 2.2) / .6) : 0;
  return joy >= 1 ? STATES.idle(time) : joy > 0 ? change(state(since), STATES.idle(time), joy) : state(name === "idle" ? time : since);
}
/** His pose at a moment of a film, and whether he is mirrored. */
export function act(a: Acting): { pose: Pose; flip: boolean } {
  const { time } = a, now = a.moods[a.moods.length - 1], before = a.moods[a.moods.length - 2] ?? { name: "idle", at: 0 };
  let pose = now ? mood(now.name, time - now.at, time) : STATES.idle(time), flip = false;
  if (now && time - now.at < CHANGE) pose = change(mood(before.name, time - before.at, time), pose, (time - now.at) / CHANGE);
  if (a.walk) {
    const { at, lasts, far, total } = a.walk, inK = smooth(cl((time - at) / .2)), outK = smooth(cl((time - at - lasts) / .25)), k = inK * (1 - outK), speed = Math.abs(total) / lasts, run = cl((speed / stride(0) - 1.5) / 1.3);
    if (k > 0) {
      const step = walk(Math.abs(far) / stride(run), run), mind = pose.face;
      pose = { ...blend(pose, step, k), face: mind, stick: pose.stick * (1 - k) };
    }
    if (total < 0) {
      // To the left: the face swings to the middle, he is mirrored there, and it swings on.
      const turn = cl((time - at) / .24) * (1 - cl((time - at - lasts) / .24));
      flip = turn >= .5;
      pose = { ...pose, face: { ...pose.face, x: pose.face.x - 9 * (1 - Math.abs(turn * 2 - 1)) } };
    }
  }
  if (a.leap) {
    const s = time - a.leap.at, up = smooth(cl(s / .14)) * (1 - smooth(cl((s - a.leap.lasts + .1) / .34))), land = s > a.leap.lasts - .03 ? Math.exp(-(s - a.leap.lasts) * 9) * cl((s - a.leap.lasts + .03) / .05) : 0;
    if (up > 0) pose = { ...blend(pose, STATES.leap(time), up), stick: pose.stick };
    if (land > .01) pose = { ...pose, hip: pose.hip + 13 * land, head: { ...pose.head, y: pose.head.y + 3 * land, squash: pose.head.squash + .05 * land } };
  }
  if (a.look) {
    const x = a.look.x * (flip ? -1 : 1) * a.look.k, y = a.look.y * a.look.k, eye = (e: Eye): Eye => ({ ...e, dx: e.dx + x * 2.6, dy: e.dy + y * 3.4 });
    pose = { ...pose, face: { ...pose.face, x: pose.face.x + (x < 0 ? x * 15 : x * 5), y: pose.face.y + y * 4, eyeF: eye(pose.face.eyeF), eyeB: eye(pose.face.eyeB) } };
  }
  return { pose: blink(pose, time, a.seed), flip };
}

// ---- loading: his face alone, around 0,0 (about 116 wide)

const headWith = (face: Face, look: Look, load: Loading, turn: number, squash: number) => drawHead(face, look, load).map(s => ({ ...s, points: place(s.points.map(([x, y]) => [x * (1 + squash), 50 + (y - 50) * (1 - squash)]), 0, 0, turn) }));
export const LOADERS = {
  /** His eyes and mouth gather into dots, chase each other round his face, and come back as a smile. */
  chase: (t: number, look: Look) => {
    const c = t % 3.4, ring = smooth(cl((c - .5) / .55)) * (1 - smooth(cl((c - 2.5) / .5))), land = Math.max(0, 1 - Math.abs(c - 3.02) / .16);
    const spin = (c - .5) * 5.4, face = c > 2.9 || c < .3 ? over(REST.face, both({ shut: c > 2.9 ? 1 : 1 - cl(c / .2), bend: 7 })) : REST.face;
    return headWith(face, look, { ring, spin }, Math.sin(ring * Math.PI) * 3, land * .04);
  },
  /** An orange spark circles him and he follows it with his eyes. */
  watch: (t: number, look: Look) => {
    const a = t * 2.6 - 1.2, c = Math.cos(a), s = Math.sin(a), face = over(REST.face, { x: c * 6 - 4, y: s * 4, ...both({ dx: c * 3.5, dy: s * 4.5, h: 1.05 }), mouth: { w: 5, bend: 1, open: 3.4 - s * 1.2, drop: .2, round: 1 } });
    const spark: Shape[] = [0, 1, 2, 3, 4, 5].map(i => ({ tone: "accent" as const, opacity: 1 - i * .17, points: dot(Math.cos(a - i * .13) * 67, Math.sin(a - i * .13) * 67 - 3, 5.2 - i * .8) }));
    return [...headWith(face, look, {}, c * 5, 0), ...spark.reverse()];
  },
  /** He looks up, thinking, while his mouth is three hopping dots. */
  dots: (t: number, look: Look) => headWith(over(STATES.think(t).face, { eyeF: { shut: 0 } }), look, { dots: 1, time: t }, Math.sin(t * 1.4) * 4, 0),
};
export type Loader = keyof typeof LOADERS;

/** The look he has everywhere, and the loading face the app uses. */
export const LOOK: Look = LOOKS.bendy;
export const LOADER: Loader = "chase";
const TONES: Record<Tone, string> = { white: "#F5F5F4", grey: "#C9C9C7", ink: "#0C0C0D", gap: "#0F1011", accent: "#FF7A3D" };
export function paintShapes(ctx: CanvasRenderingContext2D, shapes: Shape[], gap = TONES.gap): void {
  const alpha = ctx.globalAlpha;
  for (const s of shapes) {
    ctx.globalAlpha = alpha * (s.opacity ?? 1);
    ctx.fillStyle = s.tone === "gap" ? gap : TONES[s.tone];
    ctx.beginPath(); s.points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); ctx.fill();
  }
  ctx.globalAlpha = alpha;
}
