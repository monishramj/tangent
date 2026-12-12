import type { Scene } from "../dsl/schema";
import type { Timeline } from "../dsl/compile";
import { HL_FADE, MAX_VISIBLE, RETIRE_SEC } from "./scene";

/** Compile redraw windows once. Audio, captions and DOM media run independently. */
export function frameSchedule(scene: Scene, timeline: Timeline) {
  const defs = new Map(scene.objects.map(o => [o.id, o]));
  const ranges: { start: number; end: number }[] = [];
  const retirement = scene.objects.length > MAX_VISIBLE;
  const loops = new Map<string, number>();
  for (const e of timeline.events) {
    if (e.verb === "say" || e.verb === "wait") continue;
    const o = e.target && defs.get(e.target);
    let end = e.end;
    if (e.verb === "highlight" || e.verb === "indicate") end += HL_FADE;
    if (retirement) end = Math.max(end, e.anchorEnd ?? 0, e.end) + HL_FADE + RETIRE_SEC;
    if (o && e.verb === "create") {
      const age = e.args.settled && typeof o.settledAge === "number" ? o.settledAge : 0;
      if (o.type === "figure" && o.focus?.length !== 1)
        end = Math.max(end, e.start + (o.duration ?? 8) - age);
      // The code panel only changes when the active line range switches.
      if (o.type === "code" && o.highlight) {
        for (let i = 1; i < o.highlight.length; i++) {
          const t = e.start + (o.duration ?? 8) * i / o.highlight.length - age;
          if (t > e.start) ranges.push({ start: t, end: t });
        }
      }
    }
    if (o && (o.type === "person" || (o.type === "shape" && o.typing))) {
      if (e.verb === "create" || (e.verb === "fade" && Number(e.args.to) > 0)) {
        if (!loops.has(o.id)) loops.set(o.id, e.start);
      } else if (e.verb === "fade" && loops.has(o.id)) {
        ranges.push({ start: loops.get(o.id)!, end });
        loops.delete(o.id);
      }
    }
    ranges.push({ start: e.start, end });
  }
  for (const start of loops.values()) ranges.push({ start, end: timeline.totalSec });
  const merged: typeof ranges = [];
  for (const r of ranges.sort((a, b) => a.start - b.start)) {
    const last = merged[merged.length - 1];
    if (last && last.end >= r.start) last.end = Math.max(last.end, r.end);
    else merged.push(r);
  }
  return (previous: number, t: number) => {
    if (!Number.isFinite(previous) || t < previous || t >= timeline.totalSec) return true;
    return merged.some(r => r.start <= t && previous <= r.end);
  };
}
