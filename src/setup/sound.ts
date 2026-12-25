import lines from './lines.json';

/** A voice and who speaks in it: `reader` in src/voices.ts. */
export type Reader = keyof typeof lines;
export type Line = keyof typeof lines.caramel;
type Clip = { sec: number; loud: number[]; words: [string, number, number][] };
const files = import.meta.glob<string>('../assets/voices/*.mp3', { eager: true, import: 'default', query: '?url' });
const clip = (voice: Reader, line: Line) => lines[voice][line] as Clip;
const plain = (word: string) => word.toLowerCase().replace(/[^a-z']/g, '');

/** When a word is said (start, end), in seconds. */
export const spoken = (voice: Reader, line: Line, word: string) => {
  const found = clip(voice, line).words.find(w => plain(w[0]) === word);
  return found ? { start: found[1], end: found[2] } : { start: 0, end: 0 };
};
/** The moment in `to`'s reading where it says the word `from` is at. */
export function sameWord(from: Reader, to: Reader, line: Line, at: number) {
  const a = clip(from, line).words, b = clip(to, line).words, word = a.find(w => w[2] > at);
  const i = word ? b.findIndex(w => w[0] === word[0] && Math.abs(b.indexOf(w) - a.indexOf(word)) < 3) : -1;
  return i < 0 ? 0 : b[i][1];
}

/** One line at a time. Without sound (muted, no speakers) the clock still runs, so the drawings keep their timing. */
type Now = { voice: Reader; line: Line; cues: [number, () => void][]; end?: () => void; from: number; since: number };
const audio = typeof Audio === 'undefined' ? undefined : new Audio();
const loaded = new Map<string, Promise<string>>();
const watchers = new Set<(at: number, loud: number, line?: Line, voice?: Reader) => void>();
let now: Now | undefined, frame = 0, muted = false;

// As a blob: WebKit asks for media in ranges, which the app's own files are not served in.
const load = (voice: Reader, line: Line) => {
  const file = files[`../assets/voices/${voice}-${line}.mp3`];
  let url = loaded.get(file);
  if (!url) loaded.set(file, url = fetch(file).then(r => r.blob()).then(b => URL.createObjectURL(b)));
  return url;
};
/** The voice that talks through the setup. Others load when they are picked. */
export const preload = (voice: Reader) => { for (const line of Object.keys(lines.caramel) as Line[]) void load(voice, line).catch(() => {}); };
export const mute = (on: boolean) => { muted = on; if (audio) audio.muted = on; };
export const time = () => now ? now.from + (performance.now() - now.since) / 1000 : 0;
export function onSound(watcher: (at: number, loud: number, line?: Line, voice?: Reader) => void) {
  watchers.add(watcher);
  return () => { watchers.delete(watcher); };
}
const quiet = () => watchers.forEach(w => w(0, 0));

export function stop() {
  cancelAnimationFrame(frame);
  now = undefined;
  audio?.pause();
  quiet();
}

function tick() {
  const n = now;
  if (!n) return;
  // The page's own clock is smooth; the sound card's is right. Follow the second when they part.
  if (audio && !audio.paused && Math.abs(audio.currentTime - time()) > .12) { n.from = audio.currentTime; n.since = performance.now(); }
  const at = time(), { sec, loud } = clip(n.voice, n.line);
  while (n.cues.length && at >= n.cues[0][0] - .08) n.cues.shift()![1]();
  if (now !== n) return; // a cue started something else
  if (at >= sec) { stop(); n.end?.(); return; }
  watchers.forEach(w => w(at, loud[Math.min(loud.length - 1, Math.floor(at / sec * loud.length))], n.line, n.voice));
  frame = requestAnimationFrame(tick);
}

/** Says a line; each cue runs when its word is reached. */
export function say(voice: Reader, line: Line, cues: Record<string, () => void>, end?: () => void, from = 0) {
  stop();
  const n: Now = now = { voice, line, end, from, since: performance.now(), cues: Object.entries(cues).map(([word, run]) => [spoken(voice, line, word).start, run]) };
  n.cues.sort((a, b) => a[0] - b[0]);
  const begin = () => { if (now === n) { n.since = performance.now(); frame = requestAnimationFrame(tick); } };
  if (!audio) return begin();
  void load(voice, line).then(async url => {
    if (now !== n) return;
    audio.src = url; audio.muted = muted; audio.currentTime = from;
    await audio.play();
  }).catch(() => {}).then(begin);
}
