import { dotAt, screenX, screenY } from "./math";
import { clamp } from "./geometry";
import type { Camera, ItemPose, LiveItem } from "./state";

export type Bounds = [left: number, top: number, right: number, bottom: number];
type PoseAt = (item: LiveItem, time: number) => ItemPose;
const textKinds = new Set(["label", "num", "math"]);
const auditedKinds = new Set(["label", "num", "math", "piece", "bar"]);

export function activeMorph(item: LiveItem, time: number): LiveItem {
  return (
    item.events.filter((event) => event.morph && event.at <= time).pop()
      ?.morph ?? item
  );
}

export function boundsAt(
  item: LiveItem,
  pose: ItemPose,
  camera: Camera,
  time: number,
): Bounds {
  let width = item.w * item.s;
  let height = item.h * item.s;
  let { x, y } = pose;
  if (item.kind === "label" || item.kind === "num") {
    width = item.text.replace(/\{[^}]*\}/g, "0.00").length * item.size * 0.56;
    height = item.size;
    y += height / 2;
  } else if (item.kind === "math") {
    const equation = activeMorph(item, time);
    width = equation.w;
    height = equation.h;
    x = equation.x;
    y = equation.y + height / 2;
  }
  const axes = item.axes ?? item.plot?.axes ?? item.firstDot?.plot?.axes;
  if (item.kind === "dot") {
    ({ x, y } = dotAt(item, time));
    width = 44 * pose.scaleX;
    height = 44 * pose.scaleY;
    y += height / 2;
  } else if (item.kind === "mark" && axes) {
    x = screenX(axes, item.v);
    y = screenY(axes, clamp(0, axes.y0, axes.y1)) + 60;
    width = Math.max(22, item.text.length * 22);
    height = 72;
  } else if (axes || item.kind === "axes") {
    ({ x, y, w: width, h: height } = axes ?? item);
  } else if (item.kind === "line") {
    const raster = item.raster;
    x = raster.x + raster.w / 2;
    y = raster.y + raster.h;
    width = raster.w;
    height = raster.h;
  }
  const projectX = (value: number) => (value - camera.x) * camera.z + 800;
  const projectY = (value: number) => (value - camera.y) * camera.z + 450;
  return [
    projectX(x - width / 2),
    projectY(y - height),
    projectX(x + width / 2),
    projectY(y),
  ];
}

const FADE = 0.25;
/** How far from now the camera is looked at when fading text, in seconds. */
export const FADE_STEPS = [-0.25, -0.2, -0.15, -0.1, -0.05, 0, 0.05, 0.1, 0.15, 0.2, 0.25];
/** Opacity for text a moving camera carries over the frame edge: gone before a third of its height is cut, back once it is whole. `cameras` match FADE_STEPS. */
export function edgeFade(item: LiveItem, pose: ItemPose, cameras: Camera[], time: number): number {
  if (!textKinds.has(item.kind)) return 1;
  return Math.min(1, ...cameras.map((camera, i) => {
    const [left, top, right, bottom] = boundsAt(item, pose, camera, time);
    const inside = Math.min(left, top, 1600 - right, 900 - bottom);
    return clamp(1 + (3 * inside) / Math.max(1, bottom - top)) + Math.abs(FADE_STEPS[i]) / FADE;
  }));
}

// Widen or shift a settled shot when nearby text spills past its edges.
export function hold(
  items: LiveItem[],
  cues: (Camera & { at: number })[],
  pose: PoseAt,
  end: number,
): void {
  const text = items.filter(
    (item) => textKinds.has(item.kind) && item.events.length,
  );
  const world = { x: 800, y: 450, z: 1 };
  cues.forEach((cue, index) => {
    const from = Math.max(0, cue.at) + 1.3;
    const until = Math.min(cues[index + 1]?.at ?? end + 2, end + 2);
    const width = 1600 / cue.z;
    const height = 900 / cue.z;
    const margin = 44 / cue.z;
    let left = cue.x - width / 2;
    let right = cue.x + width / 2;
    let top = cue.y - height / 2;
    let bottom = cue.y + height / 2;
    for (let time = from; time < until; time += 0.3) {
      for (const item of text) {
        const state = pose(item, time);
        if (state.opacity < 0.9) continue;
        const [x0, y0, x1, y1] = boundsAt(item, state, world, time);
        if (
          x1 < cue.x - width * 0.75 ||
          x0 > cue.x + width * 0.75 ||
          y1 < cue.y - height * 0.75 ||
          y0 > cue.y + height * 0.75
        )
          continue;
        left = Math.min(left, x0 - margin);
        right = Math.max(right, x1 + margin);
        top = Math.min(top, y0 - margin);
        bottom = Math.max(bottom, y1 + margin);
      }
    }
    const zoom = Math.min(1600 / (right - left), 900 / (bottom - top));
    if (zoom < cue.z && zoom > cue.z * 0.6) {
      cue.x = (left + right) / 2;
      cue.y = (top + bottom) / 2;
      cue.z = zoom;
    }
  });
}

export function auditFilm(
  items: LiveItem[],
  pose: PoseAt,
  cameraAt: (time: number) => Camera,
  end: number,
  step = 0.25,
): string[] {
  const candidates = items.filter(
    (item) => auditedKinds.has(item.kind) && item.events.length,
  );
  const hits = new Map<
    string,
    { first: number; last: number; count: number }
  >();
  const minStep = (end * candidates.length ** 2) / 8_000_000;
  const interval = Math.max(
    minStep,
    Number.isFinite(step) && step >= 0.05 ? step : 0.25,
  );
  for (let time = 0.6; time < end; time += interval) {
    const camera = cameraAt(time);
    const visible = candidates
      .map((item) => [item, pose(item, time)] as const)
      .filter(
        ([, state]) => state.opacity > 0.9 && Math.abs(state.rotation) < 1,
      )
      .map(
        ([item, state]) => [item, boundsAt(item, state, camera, time)] as const,
      )
      .filter(
        ([, [left, top, right, bottom]]) =>
          right > 0 && left < 1600 && bottom > 0 && top < 900,
      );
    const hit = (message: string) => {
      const sample = +time.toFixed(2);
      const previous = hits.get(message);
      if (previous) {
        previous.last = sample;
        previous.count++;
      } else hits.set(message, { first: sample, last: sample, count: 1 });
    };

    for (const [item, [left, top, right, bottom]] of visible) {
      const isText = textKinds.has(item.kind);
      const margin = isText ? 24 : -12;
      if (
        item.kind === "math" &&
        activeMorph(item, time).size * camera.z < 62
      )
        hit(`${item.id} equation too small to read, use size 90-120`);
      if (
        (left < margin ||
          right > 1600 - margin ||
          top < margin ||
          (isText && bottom > 900 - margin)) &&
        (isText || (item.w * item.s * camera.z <= 1300 && item.w < 500))
      )
        hit(`${item.id} cut off by the frame`);
      if (bottom > 850 && item.kind === "label")
        hit(`${item.id} under the captions`);
      if (
        (item.kind === "label" || item.kind === "num") &&
        item.size * camera.z < 30
      )
        hit(`${item.id} too small`);
    }

    for (let i = 0; i < visible.length; i++) {
      for (let j = i + 1; j < visible.length; j++) {
        const [first, [x0, y0, x1, y1]] = visible[i];
        const [second, [u0, v0, u1, v1]] = visible[j];
        if (
          (first.w >= 400 || second.w >= 400) &&
          !textKinds.has(first.kind) &&
          !textKinds.has(second.kind)
        )
          continue;
        const width = Math.min(x1, u1) - Math.max(x0, u0);
        const height = Math.min(y1, v1) - Math.max(y0, v0);
        if (width <= 0 || height <= 0) continue;
        const smallerArea = Math.min(
          (x1 - x0) * (y1 - y0),
          (u1 - u0) * (v1 - v0),
        );
        if ((width * height) / smallerArea > 0.18)
          hit(`${first.id} overlaps ${second.id}`);
      }
    }
  }
  return [...hits.entries()]
    .filter(([, hit]) => hit.count > 2)
    .map(
      ([message, { first, last, count }]) =>
        `${message} (${first}–${last} s, ${count} frames)`,
    );
}
