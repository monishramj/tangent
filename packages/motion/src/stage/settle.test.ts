import { describe, expect, it } from "vitest";
import { expandTemplates, VARIANTS, type TemplateName } from "../dsl/templates";
import { SAMPLE_SAY, TEMPLATE_SAMPLES } from "../dsl/fixtures/samples";
import { ADVERSARIAL } from "../dsl/fixtures/adversarial";
import { validateScene } from "../dsl/validate";
import { Scene } from "../dsl/schema";
import { breakTex, checkLayout, estimateTex, MATH_FLOOR } from "./settle";

const one = (template: string, variant: string | undefined, data: unknown, extra: Record<string, unknown> = {}) =>
  expandTemplates({ beats: [{ say: SAMPLE_SAY, template, variant, data, ...extra }] });

describe("layout: no overlap, nothing off-frame", () => {
  const names = Object.keys(VARIANTS) as TemplateName[];
  const extras = [{}, { tangenter: { pose: "point", says: "Watch this" } }, { sticker: { emoji: "🔥" } }];
  for (const t of names) for (const v of VARIANTS[t]) it(`${t}/${v} settles and validates (alone, with the Tangenter, with a sticker)`, () => {
    for (const extra of extras) {
      const r = one(t, v, TEMPLATE_SAMPLES[t], extra);
      expect(r.errors).toEqual([]);
      expect(validateScene(r.scene)).toEqual([]);
      expect(checkLayout(r.scene!)).toEqual([]);
    }
  });

  for (const a of ADVERSARIAL) it(`adversarial "${a.name}": lays out cleanly or fails closed on its beat`, () => {
    const r = one(a.template, a.variant, a.data);
    if (r.scene) {
      expect(validateScene(r.scene)).toEqual([]);
      expect(checkLayout(r.scene)).toEqual([]);
    } else expect(r.errors.every(e => e.beat === 0)).toBe(true);
  });

  it("placed text keeps to the height it was given, so other font metrics can only shrink it", () => {
    const r = one("definition", "card", ADVERSARIAL.find(a => a.name === "long definition")!.data);
    for (const o of r.scene!.objects) if (o.type === "text") expect(typeof o.maxH).toBe("number");
  });

  it("a frame kept with keep:true stays put; new content settles around it", () => {
    const r = expandTemplates({ beats: [
      { say: SAMPLE_SAY, template: "callout", variant: "box", data: { text: "Swap with the bigger child" } },
      { say: "Then check again.", keep: true, objects: [{ id: "extra", type: "text", text: "one level down, every single time, until it stops", x: .5, y: .5, size: .05 }], actions: [{ at: "check", do: "create", target: "extra" }] },
    ] });
    expect(r.errors).toEqual([]);
    expect(checkLayout(r.scene!)).toEqual([]);
    expect(r.scene!.objects.find(o => o.id === "callout")?.y).toBe(.5);
  });
});

describe("long equations", () => {
  it("shrink to fit their slot, then stack at their relations past the floor", () => {
    const tex = "T(n) = T(n-1) + T(n-2) + T(n-3) + T(n-4) + T(n-5) + T(n-6) = 6T(n-1) + c \\cdot n^2 + d \\cdot n \\log n + e \\cdot n = O(6^n)";
    const r = one("math", "focus", { steps: [tex] });
    expect(r.errors).toEqual([]);
    const eq = r.scene!.objects.find(o => o.type === "Math") as { tex: string; size: number };
    expect(eq.tex).toMatch(/^\\begin\{aligned\}/);
    expect(eq.size).toBeGreaterThanOrEqual(MATH_FLOOR);
  });
  it("fail closed when even the stacked form cannot fit", () => {
    const tex = Array.from({ length: 60 }, (_, i) => `x_{${i}}`).join(" + ");
    const r = one("math", "focus", { steps: [tex] });
    expect(r.scene).toBeNull();
    expect(r.errors[0]).toMatchObject({ beat: 0 });
    expect(r.errors[0].message).toMatch(/too long/);
  });
  it("breakTex splits only at top-level relations", () => {
    expect(breakTex("a = b + (c = d) \\le e")).toBe("\\begin{aligned} a &= b + (c = d)  \\\\ &\\le e \\end{aligned}");
    expect(breakTex("a = b")).toBeNull();
    expect(breakTex("x + y")).toBeNull(); // no relation to align on
  });
  it("one relation: the right side continues on a second line at a top-level + or - (never a unary minus)", () => {
    expect(breakTex("a = -b + c")).toBe("\\begin{aligned} a &= -b  \\\\ &\\quad + c \\end{aligned}");
    const r = one("math", "derive", { steps: ["T(n) = T(n-1) + T(n-2) + T(n-3) + T(n-4) + c \\cdot n^2 + d \\cdot n \\log n + e"] });
    expect(r.errors).toEqual([]);
    expect((r.scene!.objects.find(o => o.type === "Math") as { tex: string }).tex).toContain("\\quad");
  });
  it("estimates KaTeX widths within 10% of real renders", () => {
    // [tex, width, height] in px at 100px, measured from KaTeX in WebKit (dev showcase) once its fonts had loaded
    const real: [string, number, number][] = [["T(n) = 2T(n/2) + n", 1072, 153], ["x^2 + y^2 = z^2", 649, 153], ["\\frac{a+b}{c}", 293, 249],
      ["\\sum_{k=0}^{n} 4^k (c+d+e) k^2", 965, 357], ["P(A \\mid B) = \\frac{P(B \\mid A) P(A)}{P(B)}", 1426, 286], ["f(x) = \\sqrt{x^2+1}", 844, 171]];
    for (const [tex, w] of real) expect(Math.abs(estimateTex(tex)[0] * 100 / w - 1)).toBeLessThan(.1);
  });
});

describe("checkLayout", () => {
  const scene = (objects: unknown[]) => Scene.parse({ scene: "s", objects, beats: [{ say: "Look at both of these now.", actions: (objects as { id: string }[]).map(o => ({ at: "@0", do: "create", target: o.id })) }] });
  it("flags overlapping siblings and off-frame content", () => {
    const issues = checkLayout(scene([
      { id: "a", type: "text", text: "first line of text", x: .5, y: .5, size: .06 },
      { id: "b", type: "text", text: "second line of text", x: .5, y: .52, size: .06 },
      { id: "c", type: "text", text: "off the edge", x: .99, y: .9, size: .06 },
    ]));
    expect(issues.map(i => i.kind).sort()).toEqual(["out-of-frame", "overlap"]);
    expect(validateScene(scene([{ id: "a", type: "text", text: "x", x: .5, y: .5 }, { id: "b", type: "text", text: "x", x: .5, y: .5 }]))[0]).toMatchObject({ code: "layout", beat: 0 });
  });
  it("ignores cards behind their content, connectors and things faded out", () => {
    expect(checkLayout(scene([
      { id: "card", type: "shape", shape: "rect", x: .5, y: .5, width: .5, height: .5 },
      { id: "t", type: "text", text: "inside the card", x: .5, y: .5, size: .05 },
      { id: "l", type: "line", from: [.2, .5], to: [.8, .5] },
    ]))).toEqual([]);
  });
});
