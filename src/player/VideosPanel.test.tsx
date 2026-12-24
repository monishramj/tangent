import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { VideoBundle } from "@/storage/videos";
import { saveWatchProgress } from "@/storage/watchProgress";
import VideosPanel from "./VideosPanel";

afterEach(() => { cleanup(); localStorage.clear(); });
const video = (id: string): VideoBundle => ({ id, title: `Video ${id}`, createdAt: 1, complete: true, scenes: [], source: { pdfPath: "/b.pdf", sectionId: id, sectionTitle: id } });
const videos = ["a", "b", "c"].map(video);

it("marks the one playing, says what was watched, and opens another", async () => {
  saveWatchProgress("a", 60, 60, true);
  const onOpen = vi.fn().mockRejectedValue(new Error("gone"));
  render(<VideosPanel course="Statistics" videos={videos} current="b" onOpen={onOpen} />);
  const [a, b, c] = screen.getAllByRole("button");
  expect(a.textContent).toContain("watched");
  expect(b.getAttribute("aria-current")).toBe("true");
  fireEvent.click(b);
  expect(onOpen).not.toHaveBeenCalled();
  fireEvent.click(c);
  expect(onOpen).toHaveBeenCalledWith(videos[2]);
  expect((await screen.findByRole("alert")).textContent).toContain("Couldn't open the saved video");
});

it("asks before leaving a video that is still being made", () => {
  const onOpen = vi.fn().mockResolvedValue(undefined);
  render(<VideosPanel course="Statistics" videos={videos} making onOpen={onOpen} />);
  fireEvent.click(screen.getByRole("button", { name: /Video a/ }));
  expect(onOpen).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Stay" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Video a/ }));
  fireEvent.click(screen.getByRole("button", { name: "Open it" }));
  expect(onOpen).toHaveBeenCalledWith(videos[0]);
});

it("says where videos will show up when there are none", () => {
  render(<VideosPanel course="Statistics" videos={[]} onOpen={vi.fn()} />);
  expect(screen.getByText(/listed here/)).toBeTruthy();
});
