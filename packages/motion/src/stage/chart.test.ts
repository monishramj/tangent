import { expect, it } from "vitest";
import { Scene } from "../dsl/schema";
import { expandTemplates } from "../dsl/templates";
import { validateScene } from "../dsl/validate";
import { compileOps } from "../dsl/ops";
import { endBoard } from "./board";
import { describeScene } from "./describe";
import { applyEventsAt } from "./scene";
import { chartProgress, chartScale } from "./chart";

it("scales both sides of zero, including all-negative and flat series", () => {
  const mixed = chartScale([-4, 6], 100, 2);
  expect(mixed.y(-4)).toBe(50);
  expect(mixed.y(6)).toBe(-50);
  expect(mixed.zero).toBeCloseTo(10);
  expect(chartScale([-7, -2], 100).zero).toBe(-50);
  expect(chartScale([0, 0], 100).y(0)).toBe(50);
  expect(chartScale([.001, .002], 100).y(.001)).toBe(0);
});

const data = { labels: ["6 am", "12 pm", "6 pm"], values: [-4, 3, 1], at: ["dawn", "noon", "sunset"] };
const first = { template: "chart", variant: "line", data, say: "At dawn it froze" };
const audio = (say: string) => {
  const words = say.split(" ").map((word, i) => ({ word, start: i, end: i + .8 }));
  return { words, duration: words.length };
};

it("reveals only narrated values, supports backward seeks and keeps the completed plot on a new clock", () => {
  const beats = [first, { keep: true, say: "By noon warmer" }, { keep: true, say: "At sunset cooler" }];
  const expanded = expandTemplates({ beats });
  expect(expanded.errors).toEqual([]);
  expect(validateScene(expanded.scene)).toEqual([]);
  const scene = Scene.parse(expanded.scene);
  const tl = compileOps(scene, beats.map(b => audio(b.say)), 0);
  const at = (t: number) => applyEventsAt(scene, tl, t);
  const text = (t: number) => describeScene(scene, at(t));
  const chart = scene.objects.find(o => o.type === "chart")!;
  expect(tl.events.filter(e => e.verb === "transform").map(e => e.start)).toEqual([5, 8]);
  expect(text(9)).toContain("6 pm=1");
  expect(text(4)).toContain("6 am=-4");
  expect(text(4)).not.toContain("12 pm=3");
  const p = chartProgress(chart, at(5.1).objects.get(chart.id)!, 1);
  expect(p).toBeGreaterThan(0);
  expect(p).toBeLessThan(1);
  expect(text(7)).toContain("12 pm=3");
  expect(text(7)).not.toContain("6 pm=1");
  const next = Scene.parse(expandTemplates({ beats: [{ keep: true, say: "Compare" }] }, endBoard(scene, tl)).scene);
  const resume = compileOps(next, [audio("Compare")], 0);
  expect(describeScene(next, applyEventsAt(next, resume, 0))).toContain("6 pm=1");
});

it.each(["dawn noon dawn sunset", "noon then dawn then sunset", "dawn and night"])(
  "keeps comparisons intact when the cues are ambiguous or missing in %s", say => {
    const scene = Scene.parse(expandTemplates({ beats: [{ ...first, say }] }).scene);
    expect(scene.objects.find(o => o.type === "chart")).toMatchObject({ timed: false });
  });

it("does not silently truncate a series when a label is missing", () => {
  const bad = { ...first, data: { ...data, labels: ["6 am"] } };
  expect(expandTemplates({ beats: [bad] }).errors.length).toBeGreaterThan(0);
});
