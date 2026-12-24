// @vitest-environment jsdom
import { beforeEach, expect, it } from "vitest";
import { exportKnobs, importKnobs, isChanged, knob, resetKnobs, setDevOn, setKnob } from "./knobs";

const size = knob("t.size", 5, { group: "T", label: "Size", min: 1, max: 9 });
const tint = knob("t.tint", "#FF7A3D", { group: "T", label: "Tint", kind: "colour" });
const mode = knob("t.mode", "low", { group: "T", label: "Mode", options: ["low", "high"] });
const flag = knob("t.flag", true, { group: "T", label: "Flag" });
beforeEach(() => { resetKnobs(); setDevOn(true); });

it("changes count only while developer mode is on", () => {
  setKnob("t.size", 7);
  expect(size()).toBe(7);
  setDevOn(false);
  expect(size()).toBe(5);
});

it("clamps numbers and refuses wrong types, colours and options", () => {
  setKnob("t.size", 40); expect(size()).toBe(9);
  setKnob("t.tint", "red"); expect(tint()).toBe("#FF7A3D");
  setKnob("t.mode", "huge"); expect(mode()).toBe("low");
  setKnob("t.flag", false); expect(flag()).toBe(false);
  setKnob("t.flag", true); expect(isChanged("t.flag")).toBe(false);
});

it("exports only changes and takes known ones back", () => {
  setKnob("t.size", 3); setKnob("t.mode", "high");
  const text = exportKnobs();
  expect(JSON.parse(text)).toEqual({ "t.size": 3, "t.mode": "high" });
  resetKnobs();
  expect(importKnobs(text.replace("}", ', "gone": 1}'))).toBe(2);
  expect([size(), mode()]).toEqual([3, "high"]);
  expect(() => importKnobs("nope")).toThrow();
});
