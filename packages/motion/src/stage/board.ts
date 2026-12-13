import type { Scene, SceneObject } from "../dsl/schema";
import type { SeqSnap } from "../dsl/components";
import type { Timeline } from "../dsl/compile";
import { applyEventsAt, DEFAULT_POS } from "./scene";

/** Copy only the final teaching surface. Next chunk is self-contained on seek
 * and on disk. No canvas capture, prior timelines, gestures or history chain. */
export function continuation(scene: Scene, timeline: Timeline): { initial: SceneObject[]; initialCamera?: Scene["initialCamera"] } {
  const state = applyEventsAt(scene, timeline, timeline.totalSec);
  const board: SceneObject[] = [];
  for (const o of scene.objects) {
    const s = state.objects.get(o.id);
    if (!s?.visible || s.opacity <= .05 || s.tangenter || o.type === "gif" || o.type === "mark") continue;
    const next: SceneObject = { ...o, settledOpacity: s.opacity };
    const scale = s.scale / (s.punch ?? 1);
    if (scale !== 1 || next.settledScale !== undefined) next.settledScale = scale;
    if (s.rotation || next.settledRotation !== undefined) next.settledRotation = s.rotation;
    if (s.sx !== undefined && (s.sx !== 1 || next.settledScaleX !== undefined)) next.settledScaleX = s.sx;
    if (s.color !== undefined && (s.color !== 0xffffff || next.color)) next.color = "#" + s.color.toString(16).padStart(6, "0");
    if (o.type === "figure" || o.type === "code" || o.type === "person" || (o.type === "shape" && o.typing))
      next.settledAge = s.age;
    // Keep implicit coordinates implicit so the responsive layout still runs.
    const [dx, dy] = DEFAULT_POS[o.type] ?? [.5, .5];
    if (typeof next.x === "number") next.x = s.x;
    else if (s.x !== dx || next.settledX !== undefined) next.settledX = s.x;
    if (typeof next.y === "number") next.y = s.y;
    else if (s.y !== dy || next.settledY !== undefined) next.settledY = s.y;
    if (next.type === "Array" && s.slots) next.init = s.slots.map(slot => slot.value);
    if (next.type === "Tree" && s.treeInit !== undefined) next.init = s.treeInit;
    if (next.type === "chart" && next.timed) next.shown = Number(s.snap);
    if (next.type === "share") next.remainder = s.snap === 1;
    if (next.type === "level" || next.type === "averages" || next.type === "groups" || next.type === "fraction") next.stage = Number(s.snap);
    if (next.type === "Graph") next.traversal = s.snap;
    if ((next.type === "Stack" || next.type === "Queue" || next.type === "LinkedList") && s.snap)
      next.init = (s.snap as SeqSnap).items.map(item => item.v);
    if (next.type === "person" && s.pose) next.pose = s.pose as typeof next.pose;
    board.push(next);
  }
  const ids = new Set(board.map(o => o.id));
  const initial = board.filter(o => (o.type !== "arrow" && o.type !== "line") ||
    [o.from, o.to].every(p => typeof p !== "string" || ids.has(p)));
  const camera = state.camera;
  if (!camera || (camera.x === .5 && camera.y === .5 && camera.zoom === 1)) return { initial };
  // Only the resting crop carries over. Shake and whip stretch end at the cut.
  const { x, y, zoom } = camera;
  return { initial, initialCamera: { x, y, zoom } };
}

export function endBoard(scene: Scene, timeline: Timeline) {
  return continuation(scene, timeline).initial;
}

/** A cutaway hides the board only while there is a decoded image to show.
 * Legacy timelines cleared the board on GIF entry, so hold its previous pose. */
export function displayedFrame(scene: Scene, timeline: Timeline, t: number, ready: ReadonlySet<string>) {
  const state = applyEventsAt(scene, timeline, t);
  // Legacy "reaction" events contain a search intent, never display copy.
  state.reaction = null;
  for (const o of scene.objects) {
    if (o.type !== "gif") continue;
    const clip = state.objects.get(o.id);
    if (!clip?.visible) continue;
    if (ready.has(o.id) && clip.opacity > 0) {
      for (const other of state.objects.values()) if (other !== clip) other.visible = false;
      state.camera = { x: .5, y: .5, zoom: 1, shake: 0 };
      return state;
    }
    clip.visible = false;
    if (![...state.objects.values()].some(s => s.visible && s.opacity > 0)) {
      const start = clip.born ?? 0;
      if (start > 0) return applyEventsAt(scene, timeline, Math.max(0, start - .001));
      // Some old lessons open on a reaction. Cue the first useful illustration.
      const next = timeline.events.find(e => e.verb === "create" && e.target !== o.id && e.start > t);
      if (next) return applyEventsAt(scene, timeline, next.end);
    }
  }
  return state;
}
