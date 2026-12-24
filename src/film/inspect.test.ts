import { expect, it } from "vitest";
import { emptySpells } from "./inspect";

it("reports a long empty screen, not a short gap", () => {
  const segs: [number, number][] = [[0.4, 4], [5, 9], [10, 14]];
  expect(emptySpells(t => t > 5.4 && !(t > 9 && t < 10), segs)).toEqual(["the screen is empty from 0.4 to 5.7 s (beat 1): show something there"]);
  expect(emptySpells(t => t < 11, segs)).toEqual(["the screen is empty from 11.2 to 14.2 s (beat 3): show something there"]);
  expect(emptySpells(() => true, segs)).toEqual([]);
});
