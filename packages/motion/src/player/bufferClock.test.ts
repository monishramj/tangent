import { expect, it, vi } from "vitest";
import { BufferClock, RESUME_TIMEOUT_MS, retireAudio, unlockAudioOnGesture } from "./bufferClock";

function fakeCtx() {
  const sources: { offset: number; stopped: boolean; playbackRate: { value: number }; buffer: unknown; onended: (() => void) | null }[] = [];
  const ctx = {
    currentTime: 0,
    state: "running" as AudioContextState,
    destination: {},
    resume: () => Promise.resolve(),
    decodeAudioData: () => Promise.reject(new Error("unused")),
    createBufferSource() {
      const s = { buffer: null as unknown, playbackRate: { value: 1 }, onended: null as (() => void) | null, offset: 0, stopped: false,
        connect() {}, disconnect() {}, start(_w: number, o: number) { s.offset = o; }, stop() { s.stopped = true; } };
      sources.push(s);
      return s;
    },
  };
  return { ctx: ctx as unknown as ConstructorParameters<typeof BufferClock>[1] & { currentTime: number }, sources };
}

it("tracks the context clock across play, pause, seek and end", async () => {
  const { ctx, sources } = fakeCtx();
  const clock = new BufferClock(Promise.resolve({ duration: 10 } as AudioBuffer), ctx);
  let canplay = 0, ended = 0;
  clock.addEventListener("canplay", () => canplay++);
  clock.addEventListener("ended", () => ended++);
  expect(clock.readyState).toBe(0);
  await Promise.resolve();
  expect([clock.readyState, canplay]).toEqual([4, 1]);

  ctx.currentTime = 5; clock.play();
  ctx.currentTime = 7; expect(clock.currentTime).toBe(2);
  clock.pause(); expect(sources[0].stopped).toBe(true);
  ctx.currentTime = 20; expect(clock.currentTime).toBe(2); // paused: frozen

  clock.currentTime = 8; clock.play();
  expect(sources[1].offset).toBe(8);
  ctx.currentTime = 22;
  sources[0].onended?.(); expect(ended).toBe(0); // a stale source never fires ended
  sources[1].onended?.();
  expect([clock.ended, clock.currentTime, ended]).toEqual([true, 10, 1]);

  clock.currentTime = 12; expect(clock.ended).toBe(true); // queue's boundary() sets totalSec (> WAV length): must stay ended, not replay
  clock.play(); expect(sources[2].offset).toBe(0); // play after the end restarts, like <audio>
  expect(clock.ended).toBe(false);
});

it("rate ≠ 1 plays a stretched copy at 1× (same pitch) and the clock still counts scene time", async () => {
  const { ctx, sources } = fakeCtx();
  const made: { len: number }[] = [];
  Object.assign(ctx, { createBuffer: (_c: number, len: number) => { const b = { len, copyToChannel() {} }; made.push(b); return b; } });
  const buf = { duration: 10, length: 1000, sampleRate: 100, numberOfChannels: 1, getChannelData: () => new Float32Array(1000) };
  const clock = new BufferClock(Promise.resolve(buf as unknown as AudioBuffer), ctx);
  await Promise.resolve();
  clock.playbackRate = 2; clock.play();
  expect([sources[0].playbackRate.value, made[0].len]).toEqual([1, 500]);
  ctx.currentTime = 1; expect(clock.currentTime).toBe(2);
  clock.playbackRate = 1; // restarts on the original buffer at the same scene time
  expect([sources[1].buffer, sources[1].offset]).toEqual([buf, 2]);
  ctx.currentTime = 2; expect(clock.currentTime).toBe(3);
  clock.currentTime = 4; clock.playbackRate = 2; // cached: no second stretch; offset is in stretched time
  expect([made.length, sources[sources.length - 1].offset]).toEqual([1, 2]);
});

it("a context that never starts (WebKit, no user gesture) fails play() loudly instead of playing silence", async () => {
  vi.useFakeTimers();
  try {
    const { ctx } = fakeCtx();
    Object.assign(ctx, { state: "suspended", resume: () => new Promise(() => {}) }); // WebKit leaves resume() pending
    const clock = new BufferClock(Promise.resolve({ duration: 10 } as AudioBuffer), ctx);
    await Promise.resolve();
    const played = clock.play();
    const caught = played.then(() => "resolved", (e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(RESUME_TIMEOUT_MS + 1);
    expect(await caught).toMatch(/Audio is blocked \(AudioContext suspended\)/);
  } finally { vi.useRealTimers(); }
});

it("a failed fetch/decode is kept on .error with its reason", async () => {
  const { ctx } = fakeCtx();
  const clock = new BufferClock(Promise.reject(new Error("audio 403")), ctx);
  let errors = 0;
  clock.addEventListener("error", () => errors++);
  await Promise.resolve(); await Promise.resolve();
  expect([errors, clock.error?.message, clock.readyState]).toEqual([1, "audio 403", 0]);
});

it("the first click or keypress creates and resumes the shared context", async () => {
  const resume = vi.fn(function (this: { state: string }) { this.state = "running"; return Promise.resolve(); });
  vi.stubGlobal("AudioContext", class { state = "suspended"; resume = resume; close = () => Promise.resolve(); });
  try {
    const target = new EventTarget();
    unlockAudioOnGesture(target as unknown as Window);
    target.dispatchEvent(new Event("pointerdown"));
    expect(resume).toHaveBeenCalledTimes(1);
    await Promise.resolve(); await Promise.resolve();
    target.dispatchEvent(new Event("keydown")); // running: nothing to do
    expect(resume).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); }
});

it("a retired context is closed and replaced on the next gesture", () => {
  const made: { state: string; close: ReturnType<typeof vi.fn> }[] = [];
  vi.stubGlobal("AudioContext", class {
    state = "running"; close = vi.fn(() => Promise.resolve()); resume = () => Promise.resolve();
    constructor() { made.push(this); }
  });
  try {
    const target = new EventTarget();
    unlockAudioOnGesture(target as unknown as Window);
    retireAudio(); // drop whatever an earlier test left as the shared context
    target.dispatchEvent(new Event("pointerdown"));
    expect(made.length).toBe(1);
    target.dispatchEvent(new Event("pointerdown")); // not retired: same context
    expect(made.length).toBe(1);
    retireAudio();
    target.dispatchEvent(new Event("pointerdown"));
    expect(made.length).toBe(2);
    expect(made[0].close).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); }
});

it("loads its sound only when it is near, and lets it go again", async () => {
  const { ctx } = fakeCtx(), load = vi.fn(() => Promise.resolve({ duration: 10 } as AudioBuffer)), clock = new BufferClock(load, ctx);
  expect(load).not.toHaveBeenCalled();
  clock.near(true); clock.near(true);
  await Promise.resolve();
  expect([load.mock.calls.length, clock.readyState]).toEqual([1, 4]);
  clock.currentTime = 3; clock.play(); clock.near(false);
  expect(clock.readyState).toBe(4); // playing: kept
  clock.pause(); clock.near(false);
  expect([clock.readyState, clock.currentTime]).toEqual([0, 3]);
  clock.near(true); await Promise.resolve();
  expect([load.mock.calls.length, clock.readyState]).toEqual([2, 4]);
});

it("prepares another speed in slices while it waits, and finishes at once when it has to play", async () => {
  vi.useFakeTimers();
  try {
    const { ctx, sources } = fakeCtx();
    let copied = 0;
    Object.assign(ctx, { createBuffer: () => ({ copyToChannel() { copied++; } }) });
    const buf = { duration: 60, length: 60 * 24000, sampleRate: 24000, numberOfChannels: 1, getChannelData: () => new Float32Array(60 * 24000) } as unknown as AudioBuffer;
    const waiting = new BufferClock(Promise.resolve(buf), ctx), soon = new BufferClock(Promise.resolve(buf), ctx);
    waiting.playbackRate = soon.playbackRate = 2; // set before the sound is there, as SceneQueue does
    await Promise.resolve();
    expect(copied).toBe(0); // nothing big in the turn it loads in
    void soon.play();
    expect([copied, sources.length, sources[0].buffer !== buf]).toEqual([1, 1, true]);
    await vi.runAllTimersAsync();
    expect(copied).toBe(2);
    void waiting.play(); // ready: no second copy
    expect(copied).toBe(2);
  } finally { vi.useRealTimers(); }
});
