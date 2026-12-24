import { traced } from "../devlog";
import { Blocked, CLOSING, within } from "../llm/steady";
import { plainError } from "../plainError";
import { join, tempDir } from "@tauri-apps/api/path";
import { z } from "zod";

/** Silence the sidecar puts after every beat but the last (s). Scene-to-scene pauses come from SceneQueue.gapSec. */
export const BEAT_GAP_SEC = 0.45;

const gap = z.number().min(0).max(5);
const span = z.object({ start: z.number().nonnegative(), end: z.number().nonnegative() });
const alignment = z.object({
  wav_path: z.string().min(1),
  sec: z.number().positive(),
  words: z.array(z.object({ word: z.string().min(1), start: z.number().nonnegative(), end: z.number().nonnegative() })).min(1),
  segments: z.array(span).min(1),
});

/** How each line is said. The sidecar picks the narrator (Caramel-2 or NeuTTS) and gives it these. */
export const MOODS = ["calm", "curious", "confident", "amused", "serious"] as const;
export type Mood = typeof MOODS[number];
/** `pauses[i]` lists the words of segment i (by position) that get a short pause after them. */
export type Delivery = { moods?: Mood[]; pauses?: number[][] };

/** Load the narrator while the script is being written, so scene 1 does not wait for it. Never fails a video.
 *  If setup could not download the voice it does so here, reporting as it goes, so the usual limit on silence holds. */
export async function warmVoice(signal?: AbortSignal) {
  if (signal?.aborted) return;
  try { await traced<unknown>("sidecar_call", "tts_warm", { method: "tts_warm", params: {} }, signal); } catch { /* the scene's own call reports it */ }
}

let speaking = false;
const line: { order: number; go: () => void }[] = [];
/** The narrator speaks one scene at a time, the earliest waiting one first: the viewer needs it soonest. */
async function takeTurn<T>(order: number, signal: AbortSignal | undefined, work: () => Promise<T>): Promise<T> {
  if (speaking) await new Promise<void>((resolve, reject) => {
    const leave = () => { line.splice(line.indexOf(entry), 1); reject(signal!.reason); };
    const entry = { order, go: () => { signal?.removeEventListener("abort", leave); resolve(); } };
    line.push(entry);
    signal?.addEventListener("abort", leave, { once: true });
  });
  speaking = true;
  try { return await work(); } finally {
    line.sort((a, b) => a.order - b.order); // stable: a rewritten line comes after its first version
    const next = line.shift();
    if (next) next.go(); else speaking = false;
  }
}

/** Longer than any scene takes; only for a call that is lost on the way (the sidecar has its own limits). */
const LOST_MS = 30 * 60_000;

/**
 * One WAV per scene: each segment (spoken beat) is synthesized separately and joined with `gapSec` of silence. A list specifies a pause after every beat, including the last.
 * Returns word times and each segment's {start, end} on the WAV's clock.
 * Temp WAVs are played through the scoped Tauri asset protocol (SceneQueue converts the path).
 */
export async function sidecarTts(segments: string[], options?: { signal?: AbortSignal; sceneId: string; gapSec?: number | number[] } & Delivery) {
  const checkAbort = () => {
    if (options?.signal?.aborted) throw new DOMException("TTS aborted", "AbortError");
  };
  checkAbort();
  if (!segments.length || segments.some(s => !s.trim())) throw new Error("TTS segments must not be empty");
  const gapSec = options?.gapSec === undefined ? BEAT_GAP_SEC : options.gapSec;
  const gaps = z.union([gap, z.array(gap).length(segments.length)]).parse(gapSec);
  const outPath = await join(await tempDir(), `tangent-${crypto.randomUUID()}.wav`);
  checkAbort();
  const response = await takeTurn(Number(options?.sceneId.match(/\d+$/)?.[0] ?? 0), options?.signal, () => within(LOST_MS, options?.signal, signal => traced<unknown>("sidecar_call", "tts_align", {
    method: "tts_align",
    params: { segments, out_path: outPath, gap_sec: gaps, ...(options?.moods ? { moods: options.moods } : {}), ...(options?.pauses ? { pauses: options.pauses } : {}) },
    timeoutMs: 300_000,
  }, options?.signal && signal))).catch(e => {
    checkAbort();
    // Without a narrator or a disk every scene would fail, and each one costs AI calls.
    if (/sidecar (stopped|did not start)|No space left|os error (28|112)\b/i.test(String(e))) throw new Blocked(plainError(e).replace("try again", "continue").replace("Try again", "Continue to try again"));
    if (String(e).includes(CLOSING)) throw new Blocked(CLOSING, true);
    throw e;
  });
  checkAbort();
  const audio = alignment.parse(response);
  if (audio.wav_path !== outPath) throw new Error("TTS returned an unexpected WAV path");
  if (audio.segments.length !== segments.length) throw new Error("TTS returned the wrong number of segments");
  return { wavPath: audio.wav_path, sec: audio.sec, words: audio.words, segments: audio.segments }; // raw path: the player converts it, and save copies it
}
