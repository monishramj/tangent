import { afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { noteError, openLink, reportDetails, reportUrl, scrub } from "./report";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn().mockResolvedValue(null) }));
afterEach(() => { delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__; });

it.each([
  ["ENOENT: no such file, open '/Users/sam lee/My Books/Bio 2e.pdf'", ["sam", "lee", "Books", "Bio"]],
  ["could not open /Users/sam/My Books/Bio 2e.pdf: denied", ["sam", "Books", "Bio"]],
  ["C:\\Users\\Sam Lee\\Documents\\exam 1.docx is locked", ["Sam", "Lee", "exam"]],
  ["file:///home/sam/notes.md missing", ["sam", "notes"]],
  ["no cache in /Users/sam/Library/Caches", ["sam", "Library"]],
  ["Chapter3.pdf has no pages", ["Chapter3"]],
  ["signed in as sam@school.edu with sk-ant-abc12345678", ["sam@", "abc12345678"]],
])("keeps names out of a public report: %s", (raw, secrets) => {
  for (const s of secrets) expect(scrub(raw)).not.toContain(s);
});
it("leaves an ordinary error readable", () => expect(scrub("sidecar stopped: exit code 1 after 3.5 s, 2/4 scenes")).toBe("sidecar stopped: exit code 1 after 3.5 s, 2/4 scenes"));

it("keeps the last five errors, without repeats", () => {
  for (const n of [1, 1, 2, 3, 4, 5, 6]) noteError(`failure ${n}`);
  const text = reportDetails();
  expect(text).not.toContain("failure 1");
  expect(text.match(/failure/g)).toHaveLength(5);
  expect(text).toMatch(/^Tangent \d+\.\d+\.\d+, /);
});
it("fills in a GitHub issue", () => {
  const url = new URL(reportUrl("The video stops\nafter part 2", "Tangent 1"));
  expect(url.origin + url.pathname).toBe("https://github.com/monishramj/tangent/issues/new");
  expect(url.searchParams.get("title")).toBe("The video stops");
  expect(url.searchParams.get("body")).toContain("after part 2\n\n---\n```\nTangent 1\n```");
});
it("opens links through the app", async () => {
  Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
  await openLink("https://github.com/x");
  expect(invoke).toHaveBeenCalledWith("open_link", { url: "https://github.com/x" });
});
