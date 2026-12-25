import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Thread } from "@/storage/store";
import SidePanel from "./SidePanel";

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const thread = (o: Partial<Thread> = {}): Thread => ({ id: "t1", videoId: "v", t: 65, title: "Why swap?", messages: [{ role: "user", text: "Why swap?", at: 1 }, { role: "tutor", text: "To restore the heap.", at: 2 }], ...o });

function setup(over: Record<string, unknown> = {}) {
  const props = {
    tab: "ask" as const, onTab: vi.fn(), onClose: vi.fn(), time: 7,
    threads: [] as Thread[], activeThread: null as string | null, onSelectThread: vi.fn(), onSend: vi.fn(), thinking: false,
    onSeek: vi.fn(), onResume: vi.fn(), ...over,
  };
  const view = render(<SidePanel {...props} />);
  return { ...props, ...view };
}

it("empty ask tab shows a prompt with the paused time", () => {
  setup();
  expect(screen.getByText(/Paused at 0:07/)).toBeTruthy();
});

it("Enter sends the trimmed question once; Shift+Enter and blank input do not; the draft clears", () => {
  const p = setup({ activeThread: null });
  const box = screen.getByLabelText("Ask about this moment") as HTMLTextAreaElement;
  fireEvent.keyDown(box, { key: "Enter" });
  expect(p.onSend).not.toHaveBeenCalled();
  fireEvent.change(box, { target: { value: "  why?  " } });
  fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
  expect(p.onSend).not.toHaveBeenCalled();
  fireEvent.keyDown(box, { key: "Enter" });
  expect(p.onSend).toHaveBeenCalledWith("why?", null);
  expect(box.value).toBe("");
});

it("send is disabled while thinking, and a thinking status shows in a thread", () => {
  const p = setup({ threads: [thread({ messages: [{ role: "user", text: "Why swap?", at: 1 }] })], activeThread: "t1", thinking: true });
  const box = screen.getByLabelText("Reply in thread");
  fireEvent.change(box, { target: { value: "more" } });
  expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.keyDown(box, { key: "Enter" });
  expect(p.onSend).not.toHaveBeenCalled();
  expect(screen.getByRole("status", { name: "Thinking" })).toBeTruthy();
  p.rerender(<SidePanel {...p} threads={[thread()]} thinking={false} />);
  expect(screen.queryByRole("status", { name: "Thinking" })).toBeNull();
  expect(screen.getByText("To restore the heap.")).toBeTruthy();
});

it("lists threads with reply counts and selects one", () => {
  const p = setup({ threads: [thread(), thread({ id: "t2", title: "Second", t: 3, messages: [{ role: "user", text: "Second", at: 1 }, { role: "tutor", text: "x", at: 2 }, { role: "user", text: "y", at: 3 }, { role: "tutor", text: "z", at: 4 }] })] });
  expect(screen.getByText("At 1:05, 1 reply")).toBeTruthy();
  expect(screen.getByText("At 0:03, 2 replies")).toBeTruthy();
  fireEvent.click(screen.getByText("Second"));
  expect(p.onSelectThread).toHaveBeenCalledWith("t2");
});

it("thread view: back, seek chip, and resume on the last tutor message; no Pin to notes", () => {
  const p = setup({ threads: [thread()], activeThread: "t1" });
  fireEvent.click(screen.getByRole("button", { name: "All questions" }));
  expect(p.onSelectThread).toHaveBeenCalledWith(null);
  fireEvent.click(screen.getByRole("button", { name: /▶ 1:05/ }));
  expect(p.onSeek).toHaveBeenCalledWith(65);
  expect(screen.queryByRole("button", { name: /Pin to notes/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Resume/ }));
  expect(p.onResume).toHaveBeenCalledWith(65);
});

it("hides Resume on earlier tutor messages", () => {
  const t = thread({ messages: [...thread().messages, { role: "user", text: "and?", at: 3 }, { role: "tutor", text: "Also this.", at: 4 }] });
  setup({ threads: [t], activeThread: "t1" });
  expect(screen.getAllByRole("button", { name: /Resume/ })).toHaveLength(1);
});

const tabNames = () => screen.getAllByRole("tab").map(t => t.getAttribute("aria-label"));
it("shows only the tabs it has content for; tabs switch; close button closes", () => {
  setup();
  expect(tabNames()).toEqual(["Chat"]);
  cleanup();
  const p = setup({ sections: <p>the parts</p>, checks: <p>checks list</p>, textbook: <div>PDF pages</div>, tab: "sections" });
  expect(tabNames()).toEqual(["Quiz", "Chat", "Textbook", "Sections"]);
  expect(screen.getByText("the parts")).toBeTruthy();
  expect(screen.getAllByRole("tab").map(t => t.textContent)).toEqual(["", "", "", "Sections"]); // only the open one says its name
  fireEvent.click(screen.getByRole("tab", { name: "Textbook" }));
  expect(p.onTab).toHaveBeenCalledWith("textbook");
  fireEvent.click(screen.getByRole("button", { name: "Close panel" }));
  expect(p.onClose).toHaveBeenCalledTimes(1);
  cleanup();
  setup({ tab: "textbook", textbook: <div>PDF pages</div> });
  expect(screen.getByText("PDF pages")).toBeTruthy();
});

it("tutor answers render inline LaTeX with KaTeX and keep markup as text", () => {
  const t = thread({ messages: [{ role: "user", text: "<b>hi</b>", at: 1 }, { role: "tutor", text: "It costs $n \\log n$.\n<script>alert(1)</script>", at: 2 }] });
  setup({ threads: [t], activeThread: "t1" });
  const dialog = screen.getByRole("dialog");
  expect(dialog.querySelector(".katex")).toBeTruthy();
  expect(dialog.querySelector("script")).toBeNull();
  expect(dialog.querySelector("b")).toBeNull();
  expect(dialog.textContent).toContain("<script>alert(1)</script>");
  expect(dialog.textContent).toContain("<b>hi</b>");
});

it("resizes by keyboard, clamps and restores the persisted width", () => {
  setup();
  const handle = screen.getByRole("separator", { name: "Resize panel" });
  const width = () => Number(handle.getAttribute("aria-valuenow"));
  expect(width()).toBe(400);
  fireEvent.keyDown(handle, { key: "ArrowLeft" });
  expect(width()).toBe(424);
  expect(localStorage.getItem("tangent.panelWidth")).toBe("424");
  cleanup(); setup();
  expect(screen.getByRole("separator").getAttribute("aria-valuenow")).toBe("424");
  for (let i = 0; i < 30; i++) fireEvent.keyDown(screen.getByRole("separator"), { key: "ArrowRight" });
  expect(screen.getByRole("separator").getAttribute("aria-valuenow")).toBe("320");
  for (let i = 0; i < 50; i++) fireEvent.keyDown(screen.getByRole("separator"), { key: "ArrowLeft" });
  expect(Number(screen.getByRole("separator").getAttribute("aria-valuenow"))).toBe(Math.min(900, window.innerWidth * .42));
});

it("drags through CSS without state or storage writes until release", () => {
  vi.useFakeTimers();
  vi.stubGlobal("PointerEvent", MouseEvent);
  vi.stubGlobal("innerWidth", 1440);
  setup();
  const handle = screen.getByRole("separator");
  handle.setPointerCapture = vi.fn();
  handle.releasePointerCapture = vi.fn();
  fireEvent.pointerDown(handle, { button: 0, clientX: 600 });
  expect(handle.setPointerCapture).toHaveBeenCalled();
  fireEvent.pointerMove(handle, { clientX: 500 });
  expect(handle.getAttribute("aria-valuenow")).toBe("400");
  expect(localStorage.getItem("tangent.panelWidth")).toBeNull();
  act(() => { vi.advanceTimersByTime(20); });
  expect(handle.parentElement!.style.getPropertyValue("--panel-width")).toBe("500px");
  fireEvent.pointerUp(handle);
  expect(localStorage.getItem("tangent.panelWidth")).toBe("500");
  expect(handle.releasePointerCapture).toHaveBeenCalled();
  fireEvent.pointerMove(handle, { clientX: 400 });
  expect(handle.getAttribute("aria-valuenow")).toBe("500");
  vi.useRealTimers();
});

it("ignores invalid stored widths and works when storage is unavailable", () => {
  localStorage.setItem("tangent.panelWidth", "NaN");
  setup();
  expect(screen.getByRole("separator").getAttribute("aria-valuenow")).toBe("400");
  cleanup();
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("denied"); });
  setup();
  fireEvent.keyDown(screen.getByRole("separator"), { key: "ArrowLeft" });
  expect(screen.getByRole("separator").getAttribute("aria-valuenow")).toBe("424");
});

it("tabs move with the arrow keys, Home and End", () => {
  const p = setup({ tab: "checks", sections: <p>parts</p>, checks: <p>checks</p>, textbook: <p>pages</p> });
  const quiz = screen.getByRole("tab", { name: "Quiz" });
  expect(quiz.getAttribute("aria-selected")).toBe("true");
  expect(quiz.getAttribute("tabindex")).toBe("0");
  for (const [key, name, value] of [["ArrowRight", "Chat", "ask"], ["ArrowLeft", "Sections", "sections"], ["End", "Sections", "sections"], ["Home", "Quiz", "checks"]]) {
    fireEvent.keyDown(quiz, { key });
    expect(p.onTab).toHaveBeenLastCalledWith(value);
    expect(document.activeElement).toBe(screen.getByRole("tab", { name }));
  }
});

it("leaves room for the player and allows panel resizing at the zoomed minimum window width", () => {
  vi.stubGlobal("innerWidth", 480);
  setup();
  const handle = screen.getByRole("separator", { name: "Resize panel" });
  const initial = Number(handle.getAttribute("aria-valuenow"));
  expect(initial).toBeLessThan(240);
  fireEvent.keyDown(handle, { key: "ArrowRight" });
  expect(Number(handle.getAttribute("aria-valuenow"))).toBeLessThan(initial);
});
