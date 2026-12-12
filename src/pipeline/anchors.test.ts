import { expect, it } from "vitest";
import { resolveAnchor } from "@motion/dsl/compile";
import { spokenAnchor } from "./anchors";

function aligned(say: string, at: string, speech: string) {
  const words = speech.split(" ").map((word, start) => ({ word, start, end: start + .8 }));
  const anchor = spokenAnchor(say, at, words);
  return { anchor, index: resolveAnchor(words, anchor) };
}

it("distinguishes a written number from an earlier homophone after expanding the prefix", () => {
  expect(aligned("Five plus 100 equals 105. Subtract 5.", "5",
    "five plus one hundred equals one hundred five subtract five").index).toBe(9);
  expect(aligned("Five and 5 and five", "5", "five and five and five").index).toBe(2);
});

it("preserves unique multiword cues and explicit fractional anchors", () => {
  expect(aligned("At 5 minutes", "5 minutes", "at five minutes")).toEqual({ anchor: "five minutes", index: 1 });
  expect(aligned("One two three", "@0.5", "one two three")).toEqual({ anchor: "@0.5", index: 1 });
});

it("stays near the intended moment if a phrase did not align", () => {
  expect(aligned("The first reading and the final reading", "the final", "the first reading and the last reading").index).toBe(4);
  expect(aligned("Go then go again", "again", "go then go").index).toBe(2);
});
