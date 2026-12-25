import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ReportHost } from "./ReportProblem";
import { askReport, noteError } from "@/report";

const open = vi.fn();
beforeEach(() => { open.mockReset(); vi.stubGlobal("open", open); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const body = () => new URL(open.mock.calls[0][0] as string).searchParams.get("body")!;

it("shows what is sent, and sends the words with it", async () => {
  noteError("voice failed in /Users/sam/Bio.pdf");
  render(<ReportHost />);
  expect(screen.queryByRole("dialog")).toBeNull();
  act(askReport);
  const send = screen.getByRole("button", { name: "Continue on GitHub" }) as HTMLButtonElement;
  expect(send.disabled).toBe(true);
  expect(screen.getByText(/voice failed in <file>/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/What happened/), { target: { value: "No sound" } });
  fireEvent.click(send);
  expect(body()).toContain("No sound");
  expect(body()).toContain("voice failed in <file>");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
it("leaves the details out when asked to", () => {
  render(<ReportHost />);
  act(askReport);
  fireEvent.change(screen.getByLabelText(/What happened/), { target: { value: "No sound" } });
  fireEvent.click(screen.getByRole("switch", { name: "Add details" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue on GitHub" }));
  expect(body()).toBe("No sound");
});
