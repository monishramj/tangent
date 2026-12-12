import { unlockAudioOnGesture } from "@motion/player/bufferClock";

// Register before the first library click, even if the player module loads later.
// Direct player entry points share this one registration through the module cache.
if (typeof window !== "undefined" && typeof AudioContext !== "undefined") unlockAudioOnGesture();
