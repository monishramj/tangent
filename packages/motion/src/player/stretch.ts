/**
 * WSOLA time-stretch: output is `rate`× shorter (longer below 1) at the same pitch. Speech-grade, not music-grade.
 * Output sample i corresponds to input sample ≈ i·rate (drift ≤ the ±10 ms search window), so the audio clock stays linear.
 * A generator so a minute of narration need not be done between two frames: it yields after every 20 ms of output.
 */
export function* stretching(x: Float32Array, rate: number, sampleRate: number): Generator<void, Float32Array<ArrayBuffer>> {
  if (rate === 1) return Float32Array.from(x);
  const N = 2 * Math.round(sampleRate * 0.02); // 40 ms frames
  const hop = N / 2; // synthesis hop; Hann at 50% overlap sums to 1
  const tol = Math.round(sampleRate * 0.01);
  const step = Math.max(1, Math.round(sampleRate / 3000)), lag = Math.max(1, Math.round(sampleRate / 12000)); // what is compared, in samples: speech needs no more, at any sample rate
  const outLen = Math.ceil(x.length / rate);
  const from = new Float32Array(x.length + 2 * (N + tol)); from.set(x); // silence behind the end saves a check per sample
  const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const y = new Float32Array(outLen + N);
  const w = new Float32Array(outLen + N);
  const last = from.length - N;
  const goal = new Float32Array(Math.ceil(hop / step)); // every step-th sample of what would continue the previous frame seamlessly
  let next = 0;
  for (let k = 0, os = 0; os < outLen; k++, os += hop) {
    const nominal = Math.round(os * rate);
    let best = nominal;
    if (k > 0) {
      // Pick the frame start near `nominal` whose first half best matches the natural continuation.
      for (let j = 0; j < goal.length; j++) goal[j] = from[next + j * step];
      let bestC = -Infinity;
      for (let p = Math.max(0, nominal - tol), end = Math.min(nominal + tol, last); p <= end; p += lag) {
        let c = 0;
        for (let j = 0, i = p; j < goal.length; j++, i += step) c += from[i] * goal[j];
        if (c > bestC) { bestC = c; best = p; }
      }
    }
    for (let i = 0; i < N; i++) { y[os + i] += from[best + i] * win[i]; w[os + i] += win[i]; }
    next = Math.min(best + hop, last);
    yield;
  }
  for (let i = 0; i < outLen; i++) if (w[i] > 1e-3) y[i] /= w[i];
  return y.subarray(0, outLen);
}

/** Runs a job to its end, or until `ms` are over; undefined = not done yet. */
export function advance<T>(job: Generator<void, T>, ms = Infinity): T | undefined {
  const until = performance.now() + ms;
  do { const r = job.next(); if (r.done) return r.value; } while (performance.now() < until);
}

export const stretch = (x: Float32Array, rate: number, sampleRate: number) => advance(stretching(x, rate, sampleRate))!;
