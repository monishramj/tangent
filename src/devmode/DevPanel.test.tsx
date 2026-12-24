// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { FilmScene } from "@/film/types";
import { allCalls, clearCalls, recorded } from "./calls";
import { knob, knobValue, resetKnobs, setDevOn } from "./knobs";
import { offerScene } from "./scene";

vi.mock("@/film/inspect", () => ({ filmTools: { inspect: async () => ["two labels overlap"], frames: async () => null } }));
vi.mock("@/gen/film", () => ({ filmTex: async () => ({}), remakeFilm: vi.fn() }));
import DevPanel from "./DevPanel";

const size = knob("panel.size", 5, { group: "Panel test", label: "Test size", min: 1, max: 9 });
beforeEach(() => { setDevOn(true); resetKnobs(); clearCalls(); });
afterEach(() => { cleanup(); offerScene(null); setDevOn(false); });
const openTab = (name: string) => { fireEvent.click(screen.getByText("Dev")); fireEvent.click(screen.getByRole("button", { name })); };

it("is not there outside developer mode, and records nothing", async () => {
  setDevOn(false);
  render(<DevPanel />);
  expect(screen.queryByText("Dev")).toBeNull();
  await recorded("claude", { complete: async () => "hi" }, "p");
  expect(allCalls()).toHaveLength(0);
});

it("changes a variable while the app runs, and puts it back", () => {
  render(<DevPanel />);
  openTab("Variables");
  const field = screen.getByLabelText("Test size");
  fireEvent.change(field, { target: { value: "7" } });
  fireEvent.blur(field);
  expect(size()).toBe(7);
  fireEvent.click(screen.getByRole("button", { name: "reset to 5" }));
  expect(knobValue("panel.size")).toBe(5);
});

it("keeps AI calls with their answer or error, without the abort signal", async () => {
  await recorded("claude", { complete: async () => "answer" }, "good", { step: "script", signal: new AbortController().signal });
  await expect(recorded("claude", { complete: async () => { throw new Error("no login"); } }, "bad")).rejects.toThrow("no login");
  const [bad, good] = allCalls();
  expect(bad).toMatchObject({ prompt: "bad", error: "no login" });
  expect(good).toMatchObject({ step: "script", answer: "answer" });
  expect(good.opts).not.toHaveProperty("signal");
});

it("applies an edited scene, and keeps unapplied text when playback moves on", async () => {
  const film = { sheet: "PLACE", art: "<svg/>", timing: { says: [], segs: [], words: [] }, tex: {} } as unknown as FilmScene;
  const show = vi.fn();
  const scene = { name: "Scene 1", film, edited: false, source: "", provider: { complete: async () => "" }, show, save: vi.fn() };
  render(<DevPanel />);
  act(() => offerScene(scene));
  openTab("Scene");
  await screen.findByText("two labels overlap");
  fireEvent.change(screen.getByLabelText("Animation steps"), { target: { value: "PLACE\nnew" } });
  act(() => offerScene({ ...scene, name: "Scene 2", film: { ...film } }));
  act(() => offerScene(scene));
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  await waitFor(() => expect(show).toHaveBeenCalledWith({ ...film, sheet: "PLACE\nnew" }));
});
