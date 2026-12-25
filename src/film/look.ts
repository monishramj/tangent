import { ACCENT, LETTER_CHALK, type FilmMountOptions } from "@motion/film";
import { knob } from "../devmode/knobs";

const GROUP = "Look (changes the open film at once)";
const chalk = knob("look.chalk", 1, { group: GROUP, label: "Chalk on drawings", help: "1 is the house look, 0 is flat.", min: 0, max: 2, step: 0.05 });
const letters = knob("look.letters", LETTER_CHALK, { group: GROUP, label: "Chalk on letters and numbers", help: "Above about 0.9 thin signs like = start to vanish.", min: 0, max: 2, step: 0.05 });
const shimmer = knob("look.shimmer", 4, { group: GROUP, label: "Shimmer (pictures per second)", help: "0 keeps the chalk still.", min: 0, max: 12, step: 0.5 });
export const accent = knob("look.accent", ACCENT, { group: GROUP, label: "Accent colour", kind: "colour" });
export const frameMs = knob("look.frameMs", 12, { group: GROUP, label: "Shortest time between drawn frames (ms)", help: "12 draws up to 60 a second. Lower is smoother and warmer.", min: 4, max: 100 });

export const filmLook = (): FilmMountOptions => ({ chalk: chalk(), letterChalk: letters(), shimmer: shimmer(), accent: accent() });
