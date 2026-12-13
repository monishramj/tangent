// Tutor annotation DSL: draw-on-the-live-scene marks. Targets are object ids or slots ("h.slot[0]").
import { z } from "zod";
import { parseTarget } from "./dsl/schema";

export const Annotation = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("circle"), target: z.string() }),
  z.object({ kind: z.literal("highlight"), target: z.string() }),
  z.object({ kind: z.literal("arrow-to"), target: z.string() }),
  z.object({ kind: z.literal("link"), target: z.string(), to: z.string() }),
  z.object({ kind: z.literal("label"), target: z.string(), text: z.string().min(1) }),
]);
export type Annotation = z.infer<typeof Annotation>;

/** Split raw model annotations into valid ones and dropped (malformed or target id not in the scene). */
export function checkAnnotations(raw: unknown[], ids: string[], slots?: ReadonlyMap<string, number[]>) {
  const ok: Annotation[] = [];
  const dropped: { raw: unknown; reason: string }[] = [];
  for (const r of raw) {
    const p = Annotation.safeParse(r);
    if (!p.success) { dropped.push({ raw: r, reason: "invalid annotation" }); continue; }
    const targets = p.data.kind === "link" ? [p.data.target, p.data.to] : [p.data.target];
    const bad = targets.find(target => {
      const ref = parseTarget(target);
      if (!ref || !ids.includes(ref.id)) return true;
      const available = slots?.get(ref.id);
      return available && ("slot" in ref ? !available.includes(ref.slot) : "val" in ref);
    });
    if (bad !== undefined || targets[0] === targets[1]) dropped.push({ raw: r, reason: `invalid target ${bad ?? targets[0]}` });
    else if (!ok.some(a => a.kind === p.data.kind && a.target === p.data.target &&
      (a.kind !== "link" || (p.data.kind === "link" && a.to === p.data.to)))) ok.push(p.data);
  }
  return { ok, dropped };
}
