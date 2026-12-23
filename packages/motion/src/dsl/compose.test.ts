import { describe, expect, it } from "vitest";
import { expandTemplates } from "./templates";
import { validateScene } from "./validate";
import { ACCENT } from "../stage/motion";
import { COMPOSE_EXAMPLE } from "./fixtures/compose";

const fallback = { template: "callout", variant: "underline", data: { text: "Bigger samples, steadier means" } };
const beat = (compose: unknown) => ({ ...COMPOSE_EXAMPLE, compose });

describe("compose", () => {
  it("uses a valid composition instead of the template, scoped and validated", () => {
    const r = expandTemplates({ beats: [COMPOSE_EXAMPLE] });
    expect(r.errors).toEqual([]);
    expect(r.composed).toEqual([0]);
    expect(validateScene(r.scene)).toEqual([]);
    const ids = r.scene!.objects.map(o => o.id);
    expect(ids.every(id => id.startsWith("c0_"))).toBe(true); // no callout objects: the template was not expanded
    expect(r.scene!.objects.filter(o => o.color).map(o => [o.id, o.color])).toEqual([["c0_mu", ACCENT]]);
  });
  it("falls back to the template when the composition overlaps beyond repair, leaves the frame or draws a computed type", () => {
    const cases = [
      { objects: [{ id: "a", type: "shape", shape: "rect", x: .4, y: .5, width: .3, height: .7, label: "A" }, { id: "b", type: "shape", shape: "rect", x: .62, y: .5, width: .3, height: .7, label: "B" }] }, // too big to settle apart
      { objects: [{ id: "a", type: "text", text: "off the edge", x: 1.1, y: .5, size: .05 }] },
      { objects: [{ id: "a", type: "Array", init: [1, 2, 3] }] },
    ];
    for (const compose of cases) {
      const r = expandTemplates({ beats: [{ ...beat(compose), ...fallback }] });
      expect(r.errors).toEqual([]);
      expect(r.composed).toEqual([]);
      expect(r.dropped).toHaveLength(1);
      expect(r.scene!.objects.some(o => o.id === "callout")).toBe(true);
    }
  });
  it("strips colours, keeps one accent, sizes text on the type scale and creates forgotten objects", () => {
    const r = expandTemplates({ beats: [beat({ objects: [
      { id: "a", type: "text", text: "tiny", x: .3, y: .5, size: .01, color: "#ff0000", accent: true },
      { id: "b", type: "text", text: "also accent", x: .7, y: .5, size: .05, accent: true },
    ] })] });
    expect(r.composed).toEqual([0]);
    const [a, b] = r.scene!.objects as Record<string, unknown>[];
    expect(a.color).toBe(ACCENT); expect(b.color).toBeUndefined();
    expect(a.size).toBeGreaterThanOrEqual(.032);
    const acts = (r.scene!.beats[0] as { actions: { do: string; target?: string }[] }).actions;
    expect(acts.filter(x => x.do === "create").map(x => x.target).sort()).toEqual(["c0_a", "c0_b"]);
  });
  it("composed and templated beats mix in one scene, each frame cleared for the next", () => {
    const r = expandTemplates({ beats: [COMPOSE_EXAMPLE, { say: "So bigger is calmer.", ...fallback }] });
    expect(r.errors).toEqual([]);
    expect(r.composed).toEqual([0]);
    expect(validateScene(r.scene)).toEqual([]);
  });
});
