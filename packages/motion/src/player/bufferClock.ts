/**
 * A scene's audio as a decoded buffer on one shared AudioContext, shaped like the bits of HTMLAudioElement SceneQueue uses.
 * Why: one <audio> per scene made WebKit re-activate its audio session on every play/pause/seek, and that sync IPC to the
 * GPU process deadlocked the whole webview (frozen window, no right-click). One context that keeps running = one activation.
 */
import { advance, stretching } from "./stretch";

type Ctx = Pick<AudioContext, "currentTime" | "state" | "destination" | "createBufferSource" | "createBuffer" | "resume" | "decodeAudioData">;
let shared: AudioContext | null = null;
const sharedCtx = () => (shared ??= new AudioContext());

/**
 * WebKit only lets an AudioContext start inside a user gesture. Scenes arrive minutes after the "Make video" click, so a
 * context created then stays "suspended": silent, frozen clock, and resume() never settles. Create + resume it on a
 * click/keypress instead. Listeners stay attached: a retired context is swapped for a fresh one on the next gesture.
 */
export function unlockAudioOnGesture(target: Pick<Window, "addEventListener"> = window) {
  const unlock = () => {
    if (retired && shared) { void shared.close().catch(() => {}); shared = null; }
    retired = false;
    const ctx = sharedCtx();
    if (ctx.state !== "running") void ctx.resume().catch(() => {});
  };
  ["pointerdown", "keydown"].forEach(t => target.addEventListener(t, unlock, true));
}
let retired = false;
/**
 * A long-lived context was seen playing into nothing (clock ticking, no sound, no error) after hours of uptime.
 * The player retires it on unmount (and un-retires on mount, for StrictMode) so each video gets a fresh one.
 */
export function retireAudio(value = true) { retired = value; }
/** How long play() waits for a suspended context to run before calling it blocked (WebKit leaves resume() pending). */
export const RESUME_TIMEOUT_MS = 1500;

/** Preparing the copy for another speed ahead of time: this long at once, then a pause, so a playing video never misses a frame. */
const SLICE_MS = 5, REST_MS = 20;

export class BufferClock extends EventTarget {
  preload = "auto";
  readyState = 0;
  error: Error | null = null; // like HTMLMediaElement.error: why loading/decoding failed
  private buffer: AudioBuffer | null = null;
  private src: AudioBufferSourceNode | null = null;
  preservesPitch = true; // always: rates ≠ 1 play a WSOLA-stretched copy at 1×, so the voice keeps its pitch
  private rate = 1;
  private stretched = new Map<number, AudioBuffer>();
  private job: { rate: number; run: Generator<void, AudioBuffer> } | null = null;
  private startedAt = 0; // ctx time when the current source started
  private pos = 0; // buffer position at startedAt (or while stopped)

  private loading = false;

  /** A function loads the sound only once it is `near`: decoded narration is big, and a long video has a hundred scenes. */
  constructor(private load: Promise<AudioBuffer> | (() => Promise<AudioBuffer>), private ctx: Ctx) {
    super();
    if (typeof load !== "function") this.near(true);
  }
  near(on: boolean) {
    if (on && !this.buffer && !this.loading) {
      this.loading = true;
      (typeof this.load === "function" ? this.load() : this.load).then(b => { this.loading = false; this.buffer = b; this.readyState = 4; this.dispatchEvent(new Event("canplay")); this.prepare(); },
        e => { this.loading = false; this.error = e instanceof Error ? e : new Error(String(e)); this.dispatchEvent(new Event("error")); });
    } else if (!on && this.buffer && !this.src && typeof this.load === "function") {
      this.buffer = null; this.readyState = 0; this.stretched.clear(); this.job = null;
    }
  }

  /** Like <audio>: stopped at the end. Setting currentTime to/past the end keeps it ended, or SceneQueue's boundary() would replay the scene. */
  get ended() { return !this.src && !!this.buffer && this.pos >= this.buffer.duration; }
  get duration() { return this.buffer?.duration ?? NaN; }
  get currentTime() { return this.src ? Math.min(this.pos + (this.ctx.currentTime - this.startedAt) * this.rate, this.duration) : this.pos; }
  set currentTime(t: number) {
    const playing = !!this.src;
    this.stop();
    this.pos = Math.max(0, Math.min(t, this.duration || t));
    if (playing) this.start();
  }

  play() {
    if (!this.buffer || this.src) return Promise.resolve();
    if (this.pos >= this.buffer.duration) this.pos = 0; // like <audio>: play after the end restarts
    this.start();
    if (this.ctx.state === "running") return Promise.resolve();
    // Not running = no sound and a frozen clock. Fail loudly instead of showing captions over silence.
    const blocked = () => new Error(`Audio is blocked (AudioContext ${this.ctx.state}). Click anywhere, then press play.`);
    return new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(blocked()), RESUME_TIMEOUT_MS);
      this.ctx.resume().then(() => this.ctx.state === "running" ? resolve() : reject(blocked()), e => reject(e instanceof Error ? e : blocked()))
        .finally(() => clearTimeout(t));
    });
  }
  get playbackRate() { return this.rate; }
  set playbackRate(r: number) {
    if (r === this.rate) return;
    const playing = !!this.src;
    this.pause();
    this.rate = r;
    if (playing) this.start(); else this.prepare();
  }
  pause() { if (this.src) { this.pos = this.currentTime; this.stop(); } }

  private start() {
    const s = this.ctx.createBufferSource();
    s.buffer = this.forRate()!;
    s.connect(this.ctx.destination);
    s.onended = () => {
      if (this.src !== s) return;
      this.src = null; this.pos = this.duration;
      this.dispatchEvent(new Event("ended"));
    };
    this.startedAt = this.ctx.currentTime;
    s.start(0, this.pos / this.rate);
    this.src = s;
  }
  /** The buffer to play at 1× for the current rate, cached per rate. Whatever `prepare` has not done yet is done here. */
  private forRate(ms = Infinity): AudioBuffer | undefined {
    const rate = this.rate;
    if (rate === 1) return this.buffer!;
    if (this.stretched.has(rate)) return this.stretched.get(rate);
    if (this.job?.rate !== rate) this.job = { rate, run: this.copyAt(this.buffer!, rate) };
    const out = advance(this.job.run, ms);
    if (out) { this.stretched.set(rate, out); this.job = null; }
    return out;
  }
  private *copyAt(b: AudioBuffer, rate: number) {
    const out = this.ctx.createBuffer(b.numberOfChannels, Math.ceil(b.length / rate), b.sampleRate);
    for (let c = 0; c < b.numberOfChannels; c++) out.copyToChannel(yield* stretching(b.getChannelData(c), rate, b.sampleRate), c);
    return out;
  }
  private preparing = false;
  private prepare() {
    if (this.preparing || !this.buffer || this.forRate(0)) return;
    this.preparing = true;
    setTimeout(() => { this.preparing = false; if (this.buffer && !this.forRate(SLICE_MS)) this.prepare(); }, REST_MS);
  }
  private stop() {
    const s = this.src;
    this.src = null;
    if (s) { s.onended = null; s.stop(); s.disconnect(); }
  }
}

export function bufferClock(url: string, ctx: Ctx = sharedCtx()) {
  const load = () => fetch(url).then(r => { if (!r.ok) throw new Error(`audio ${r.status}`); return r.arrayBuffer(); }).then(b => ctx.decodeAudioData(b));
  return new BufferClock(load, ctx);
}
