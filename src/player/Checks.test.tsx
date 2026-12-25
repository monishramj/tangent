import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Checks from "./Checks";
import type { Checkpoint } from "@/gen/checkpoints";

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
afterEach(cleanup);

const cp = (id: string, afterScene: number, prompt: string): Checkpoint =>
  ({ id, afterScene, kind: "mcq", prompt, choices: ["a", "b"], answer: "a", explanation: "x", source: "textbook" });
const all = [cp("c1", 0, "One?"), cp("c2", 0, "Two?"), cp("c3", 1, "Three?"), cp("c4", 2, "Four?")];
const base = { onOpen: vi.fn(), onQuiz: vi.fn(), isReady: () => true, complete: false };

it("says when there are no checks yet", () => {
  render(<Checks {...base} checkpoints={[]} status={{}} />);
  expect(screen.getByText(/once they are ready/)).toBeTruthy();
});

it("lists every question in order with its status; ready ones open, others are disabled", () => {
  const onOpen = vi.fn();
  render(<Checks {...base} checkpoints={all} status={{ c1: "right", c2: "wrong", c3: "skipped" }} active="c2" onOpen={onOpen} isReady={c => c.afterScene < 2} />);
  const rows = within(screen.getByRole("list", { name: "Quiz questions" })).getAllByRole("button") as HTMLButtonElement[];
  expect(rows.map(c => c.getAttribute("aria-label"))).toEqual(["Question 1: One? (right)", "Question 2: Two? (wrong)", "Question 3: Three? (skipped)", "Question 4: Four? (upcoming)"]);
  expect(rows[1].getAttribute("aria-current")).toBe("true");
  expect(rows[3].disabled).toBe(true);
  expect(rows[3].textContent).toContain("Not ready yet");
  fireEvent.click(rows[2]);
  expect(onOpen).toHaveBeenCalledWith(all[2]);
});

it("counts what is ready, then what is right, and offers no quiz when nothing is ready", () => {
  const onQuiz = vi.fn();
  const { rerender } = render(<Checks {...base} onQuiz={onQuiz} checkpoints={all} status={{}} isReady={c => c.afterScene < 1} />);
  expect(screen.getByText("2 of 4 ready")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Take the quiz" }));
  expect(onQuiz).toHaveBeenCalledTimes(1);
  rerender(<Checks {...base} onQuiz={onQuiz} checkpoints={all} status={{}} isReady={() => false} />);
  expect((screen.getByRole("button", { name: "Take the quiz" }) as HTMLButtonElement).disabled).toBe(true);
  rerender(<Checks {...base} checkpoints={all} status={{ c1: "right" }} complete />);
  expect(screen.getByText("1 of 4 right")).toBeTruthy();
});
