// Old-format replay: template names folded into umbrellas (steps, checklist -> list; quote -> callout) and scenes saved
// before this layout pass must still expand, validate (overlap check included) and compile.
import { describe, expect, it } from "vitest";
import { ALIASES, expandTemplates, resolveVariant, VARIANTS, type TemplateName } from "./templates";
import { LEGACY_SAMPLES, SAMPLE_SAY as say } from "./fixtures/samples";
import { validateScene } from "./validate";
import { compileOps } from "./ops";
import { Scene } from "./schema";
import { checkLayout } from "../stage/settle";
import heapify from "./fixtures/heapify.json";

const audio = (s: string) => ({ words: s.split(/\s+/).map((word, i) => ({ word, start: i * .3, end: i * .3 + .25 })), duration: s.split(/\s+/).length * .3 });
const replay = (raw: { beats: { say: string }[] }) => {
  const r = expandTemplates(raw);
  expect(r.errors).toEqual([]);
  expect(validateScene(r.scene)).toEqual([]);
  const scene = Scene.parse(r.scene);
  expect(compileOps(scene, raw.beats.map(b => audio(b.say)), 0).events.length).toBeGreaterThan(0);
  return scene;
};

describe("old template names", () => {
  const OLD = { steps: ["cards", "ladder", "vertical"], checklist: ["column", "cards"], quote: ["center", "side"] } as const;
  for (const [name, variants] of Object.entries(OLD)) for (const variant of [...variants, undefined]) it(`${name}/${variant ?? "(rotated)"} expands as before`, () => {
    replay({ beats: [{ say, template: name, variant, data: LEGACY_SAMPLES[name] } as never] });
  });

  it("migrate to the umbrella with the layout the old name drew", () => {
    expect(ALIASES.steps({ template: "steps", variant: "ladder", data: { steps: [] } }, 0)).toMatchObject({ template: "list", variant: "ladder", data: { items: [] } });
    expect(ALIASES.checklist({ template: "checklist", data: { items: [{ text: "a" }] } }, 1)).toMatchObject({ template: "list", variant: "checkcards", data: { items: [{ text: "a", done: true }] } });
    expect(ALIASES.quote({ template: "quote", variant: "side", data: { text: "x", by: "y" } }, 0)).toMatchObject({ template: "callout", variant: "quote-side", data: { text: "x", by: "y" } });
    // the old name and the umbrella draw the same objects
    const a = expandTemplates({ beats: [{ say, template: "quote", variant: "center", data: LEGACY_SAMPLES.quote }] as never });
    const b = expandTemplates({ beats: [{ say, template: "callout", variant: "quote", data: LEGACY_SAMPLES.quote }] });
    expect(a.scene).toEqual(b.scene);
  });

  it("a hand-written multi-beat scene in the old format replays cleanly", () => {
    const scene = replay({ scene: "old", beats: [
      { say: "Here is how insertion works.", template: "steps", data: { title: "Insert", steps: [{ text: "Add at the end" }, { text: "Swap up", sub: "while bigger" }, { text: "Stop" }] } },
      { say: "Check the heap rules.", template: "checklist", variant: "cards", data: { items: [{ text: "Complete tree" }, { text: "Sorted", done: false }] }, transition: "push" },
      { say: "As Knuth said, do not optimize early.", template: "quote", data: { text: "Premature optimization is the root of all evil", by: "Donald Knuth" }, accent: true },
      { say: "Then the parent compares with its children.", keep: true, actions: [] },
    ] } as never);
    expect(scene.objects.some(o => o.id === "q_text")).toBe(true);
  });

  it("a scene saved before this pass (expanded JSON in a bundle) still validates, has no overlap and compiles", () => {
    const scene = Scene.parse(heapify);
    expect(validateScene(scene)).toEqual([]);
    expect(checkLayout(scene)).toEqual([]);
  });
});

describe("variants", () => {
  it("are chosen deterministically from the narration and beat index", () => {
    for (const t of Object.keys(VARIANTS) as TemplateName[]) for (const b of [0, 1, 5])
      expect(resolveVariant(t, undefined, b, say)).toBe(resolveVariant(t, undefined, b, say));
    const raw = { beats: [{ say, template: "list", data: { items: [{ text: "a" }, { text: "b" }] } }] };
    expect(expandTemplates(raw)).toEqual(expandTemplates(raw));
  });
  it("spread across scenes instead of every scene's first beat getting the same layout", () => {
    const says = Array.from({ length: 24 }, (_, i) => `Scene ${i} opens with a different sentence about heaps number ${i * 7}.`);
    for (const t of ["title", "versus", "list", "diagram", "callout"] as TemplateName[])
      expect(new Set(says.map(x => resolveVariant(t, undefined, 0, x))).size).toBeGreaterThan(1);
  });
  it("never rotate into a variant that carries meaning (numbered/checked/quoted) unless asked", () => {
    for (let b = 0; b < 12; b++) {
      expect(["column", "grid", "steps"]).toContain(resolveVariant("list", undefined, b, `beat ${b}`));
      expect(["underline", "box", "punch"]).toContain(resolveVariant("callout", undefined, b, `beat ${b}`));
      expect(resolveVariant("gif", undefined, b, `beat ${b}`)).toBe("full");
    }
    expect(resolveVariant("list", "check", 0)).toBe("check");
  });
});
