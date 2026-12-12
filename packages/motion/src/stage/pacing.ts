import type { Scene } from "../dsl/schema";
import type { Timeline } from "../dsl/compile";
import { HL_FADE, MAX_VISIBLE, RETIRE_SEC } from "./scene";

/** In an idle span everything on the canvas is constant. The audio clock,
 * captions and DOM images keep running. Record an interval once per animation
 * instead of calculating every object's state at display refresh rate. */
export function frameSchedule(scene: Scene, timeline: Timeline) {
  const continuous = scene.objects.some(o => o.type === "person" || o.type === "figure" ||
    (o.type === "shape" && o.typing) || (o.type === "code" && o.highlight?.length));
  const ranges: { start: number; end: number }[] = [];
  const retirement = scene.objects.length > MAX_VISIBLE;
  for (const e of timeline.events) {
    if (e.verb === "say" || e.verb === "wait") continue;
    let end = e.end;
    if (e.verb === "highlight" || e.verb === "indicate") end += HL_FADE;
    if (retirement) end = Math.max(end, e.anchorEnd ?? 0, e.end) + HL_FADE + RETIRE_SEC;
    const last = ranges[ranges.length - 1];
    if (last && last.end >= e.start) last.end = Math.max(last.end, end);
    else ranges.push({ start: e.start, end });
  }
  return (previous: number, t: number) => {
    if (!Number.isFinite(previous) || t < previous || t >= timeline.totalSec || continuous) return true;
    return ranges.some(r => r.start <= t && previous <= r.end);
  };
}
