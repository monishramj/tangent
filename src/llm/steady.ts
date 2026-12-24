// What to do when an AI call fails: wait and ask again, or stop and tell the user why.
import type { LLMProvider } from "./provider";
import { getChoice, providerLabels } from "./registry";

/** Work that cannot go on until the user does something. `message` is plain text for the user. */
export class Blocked extends Error {
  /** The app itself is closing: nothing failed, and nothing may be saved as if it had. */
  constructor(message: string, readonly closing = false) { super(message); }
}
export const CLOSING = "Tangent is closing"; // life.rs

/** Milliseconds before each new try after a passing fault (network, rate limit, overloaded). */
const WAITS = [2_000, 8_000, 30_000];
const LIMIT = /usage limit|limit reached|(hit|reached|exceeded) your .{0,30}limit|out of (extra )?usage|credit balance|insufficient_quota|quota exceeded/i;
const SIGN_IN = /run \/login|not (logged|signed) in|(log|sign) ?in again|invalid api key|authentication_error|oauth token|unauthorized|\b401\b/i;
const PASSING = /rate.?limit|too many requests|overloaded|\b(429|50[0234]|529)\b|internal server error|connection|network|fetch failed|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|socket|stream disconnected|temporarily/i;

const text = (e: unknown) => e instanceof Error ? e.message : String(e);
function blockedBy(raw: string): Blocked | undefined {
  const name = providerLabels[getChoice()];
  if (raw.includes(CLOSING)) return new Blocked(CLOSING, true);
  if (/rate.?limit/i.test(raw) && !/usage limit/i.test(raw)) return;
  if (LIMIT.test(raw)) {
    const at = /resets?\s+(?:at\s+)?([^\n|.]{2,40})/i.exec(raw)?.[1].trim();
    return new Blocked(`You've used up your ${name} limit${at ? `. It resets ${at}` : ""}. Continue after that.`);
  }
  if (SIGN_IN.test(raw)) return new Blocked(`${name} is signed out. Sign in to it again, then continue.`);
  if (/not found in PATH/i.test(raw)) return new Blocked(`${name} isn't installed on this computer. Install it, then continue.`);
}

/** Rejects after `ms` of time awake (a timer that slept through the night counts one tick), or at once when cancelled. */
export function within<T>(ms: number, signal: AbortSignal | undefined, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const end = () => { clearInterval(timer); signal?.removeEventListener("abort", abort); };
    const stop = (reason: unknown) => { end(); reject(reason); controller.abort(reason); };
    const abort = () => stop(signal!.reason);
    let left = ms;
    const timer = setInterval(() => { if ((left -= 1000) <= 0) stop(new Error("The call timed out without an answer")); }, 1000);
    signal?.addEventListener("abort", abort, { once: true });
    work(controller.signal).then(value => { end(); resolve(value); }, error => { end(); reject(error); });
  });
}
export const pause = (ms: number, signal?: AbortSignal) => within(ms + 60_000, signal, () => new Promise<void>(resolve => setTimeout(resolve, ms)));

/** Ask again after passing faults; turn a used-up limit, a missing sign-in or no connection into `Blocked`. */
export async function steadily<T>(call: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await call(); } catch (e) {
      signal?.throwIfAborted();
      if (e instanceof Blocked) throw e;
      const raw = text(e), blocked = blockedBy(raw);
      if (blocked) throw blocked;
      if (!PASSING.test(raw)) throw e;
      if (attempt >= WAITS.length) throw new Blocked(`Couldn't reach ${providerLabels[getChoice()]}. Check your connection, then continue.`);
      await pause(WAITS[attempt], signal);
    }
  }
}

/** The same model, asked with patience. Never another one. */
export const steady = (provider: LLMProvider): LLMProvider => ({
  complete: (prompt, opts = {}) => steadily(async () => {
    // The CLI has its own limit; this one catches a call that is lost on the way.
    const answer = await within((opts.timeoutMs ?? 120_000) + 30_000, opts.signal, signal => provider.complete(prompt, { ...opts, signal }));
    // Some CLI versions print the limit message as if it were the answer.
    if (answer.length < 300 && /^\W*(claude (ai )?usage limit|you've hit your)/i.test(answer)) throw new Error(answer);
    return answer;
  }, opts.signal),
});
