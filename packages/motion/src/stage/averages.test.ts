import { expect, it } from "vitest";
import { averages, decimal } from "../dsl/averages";
import { compile } from "../dsl/compile";
import { Scene } from "../dsl/schema";
import { expandTemplates, TEMPLATES } from "../dsl/templates";
import { endBoard } from "./board";
import { describeScene } from "./describe";
import { applyEventsAt } from "./scene";
import { frameSchedule } from "./pacing";

it("sorts a copy, uses both middle values, and distinguishes rounded results", () => {
  const values = [30, 15, 2, 10];
  expect(averages({ values, raiseTo: 42 }, 3)).toEqual({ sorted: [2, 10, 15, 42], median: 12.5, mean: 17.25, delta: 12 });
  expect(values).toEqual([30, 15, 2, 10]);
  expect(decimal(1 / 3)).toBe("≈0.33");
  expect(decimal(10 / 4)).toBe("2.5");
  expect(TEMPLATES.averages.safeParse({ title: "A change", values, raiseTo: 20 }).success).toBe(false);
});

it("anchors the change to a later line, rewinds, and carries the result to the next chunk", () => {
  const lines = ["See the middle delivery and the mean", "The last order is delayed", "Share the delay"];
  const beats = [
    { say: lines[0], template: "averages", data: { title: "Wait times", values: [10, 12, 14, 16, 18], raiseTo: 38,
        middleAt: "middle", meanAt: "mean", at: "delayed", whyAt: "Share" } },
    ...lines.slice(1).map(say => ({ say, keep: true })),
  ];
  const scene = Scene.parse(expandTemplates({ beats }).scene);
  const audio = lines.map(line => ({ words: line.split(" ").map((word, i) => ({ word, start: i, end: i + .9 })), duration: line.split(" ").length }));
  const tl = compile(scene, audio, 0);
  const read = (t: number) => describeScene(scene, applyEventsAt(scene, tl, t));
  expect(read(10)).toContain("median 14, mean 14");
  expect(read(11.25)).toContain("median 14, mean 18");
  expect(read(10)).not.toContain("38");
  const schedule = frameSchedule(scene, tl);
  expect(schedule(10, 10.1)).toBe(false);
  expect(schedule(11, 11.1)).toBe(true);
  const next = Scene.parse(expandTemplates({ beats: [{ say: lines[2], keep: true }] }, endBoard(scene, tl)).scene);
  const state = applyEventsAt(next, compile(next, [audio[2]], 0), .1);
  expect(describeScene(next, state)).toContain("14, 16, 38, median 14, mean 18");
});
