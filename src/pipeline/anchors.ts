import { resolveAnchor, type Word } from "@motion/dsl/compile";
import { FRACTION_ANCHOR } from "@motion/dsl/schema";
import { esc } from "@motion/dsl/tplkit";
import { mathToSpeech } from "../speech/mathToSpeech";

/** Resolve against the actual voice track. Expanding numbers and units can
 * make two different phrases sound identical. Only in that case, or if the
 * aligner missed the phrase, do we need to expand the preceding text. */
export function spokenAnchor(say: string, at: string, words: Word[]): string {
  if (FRACTION_ANCHOR.test(at) || !words.length) return at;
  const phrase = mathToSpeech(at);
  const first = phrase ? resolveAnchor(words, phrase) : -1;
  if (first >= 0 && resolveAnchor(words.slice(first + 1), phrase) < 0) return phrase;

  const pos = say.search(new RegExp("(?<![\\w'])" + esc(at) + "(?![\\w'])", "i"));
  const prefix = pos > 0 ? mathToSpeech(say.slice(0, pos)) : "";
  const expected = Math.min(words.length - 1, prefix.split(/\s+/).filter(w => /[a-z']/i.test(w)).length);
  let closest = first;
  for (let i = first; i >= 0 && i < expected;) {
    const offset = resolveAnchor(words.slice(i + 1), phrase);
    if (offset < 0) break;
    i += 1 + offset;
    if (Math.abs(i - expected) < Math.abs(closest - expected)) closest = i;
  }
  if (first >= 0 && closest === first) return phrase;
  // Anchor by word index. Reusing the text of a fallback word such as
  // "the" would send the compiler back to its first occurrence.
  return "@" + ((closest < 0 ? expected : closest) + .5) / words.length;
}
