// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Blocked, steady, within } from "./steady";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const failing = (...errors: string[]) => vi.fn(async () => { const e = errors.shift(); if (e) throw new Error(e); return "ok"; });

it("asks again after passing faults, waiting longer each time", async () => {
  const complete = failing("API Error: 529 overloaded", "fetch failed");
  const answer = steady({ complete }).complete("q");
  await vi.advanceTimersByTimeAsync(1_900); expect(complete).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(200); expect(complete).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(7_000); expect(complete).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1_100);
  expect(await answer).toBe("ok");
});

it("gives up after three waits with a plain reason", async () => {
  const complete = vi.fn(async () => { throw new Error("Connection error."); });
  const answer = steady({ complete }).complete("q").catch(e => e);
  await vi.advanceTimersByTimeAsync(41_000);
  expect(await answer).toBeInstanceOf(Blocked);
  expect((await answer).message).toMatch(/Couldn't reach Claude Code/);
  expect(complete).toHaveBeenCalledTimes(4);
});

it.each([
  ["claude exited 1: You've hit your limit · resets 3pm (Europe/Paris)", /used up your Claude Code limit\. It resets 3pm \(Europe\/Paris\)/],
  ["claude exited 1: Invalid API key · Please run /login", /signed out/],
  ["claude not found in PATH, ~/.local/bin or /opt/homebrew/bin", /isn't installed/],
])("does not spend tries on %s", async (raw, expected) => {
  const complete = vi.fn(async () => { throw new Error(raw); });
  const error = await steady({ complete }).complete("q").catch(e => e);
  expect(error).toBeInstanceOf(Blocked);
  expect(error.message).toMatch(expected);
  expect(complete).toHaveBeenCalledTimes(1);
});

it("treats a limit message sent as the answer as a failure, and other failures as they are", async () => {
  await expect(steady({ complete: async () => "Claude AI usage limit reached|1766600000" }).complete("q")).rejects.toBeInstanceOf(Blocked);
  await expect(steady({ complete: async () => { throw new Error("claude timed out"); } }).complete("q")).rejects.toThrow("claude timed out");
});

it("ends a call that never returns, and cancels it", async () => {
  let seen: AbortSignal | undefined;
  const answer = steady({ complete: (_, o) => { seen = o?.signal; return new Promise(() => {}); } }).complete("q", { timeoutMs: 10_000 }).catch(e => e);
  await vi.advanceTimersByTimeAsync(41_000);
  expect((await answer).message).toMatch(/timed out/);
  expect(seen?.aborted).toBe(true);
});

it("cancelling stops the waiting at once", async () => {
  const controller = new AbortController();
  const answer = steady({ complete: failing("network down") }).complete("q", { signal: controller.signal }).catch(e => e);
  await vi.advanceTimersByTimeAsync(500);
  controller.abort(new Error("stopped"));
  expect((await answer).message).toBe("stopped");
});

it("a computer that slept through the limit still gets the rest of it", async () => {
  const call = within(5_000, undefined, () => new Promise(resolve => setTimeout(() => resolve("late"), 3_000)));
  vi.setSystemTime(Date.now() + 8 * 3_600_000);
  await vi.advanceTimersByTimeAsync(3_000);
  expect(await call).toBe("late");
});
