import { expect, it, vi } from "vitest";
import { ClaudeCodeCLI, claudeArgs } from "./claudeCli";

it("passes Claude aliases and optional effort to the CLI", () => {
  expect(claudeArgs()).toContain("haiku");
  expect(claudeArgs()).not.toContain("--effort");
  const args = claudeArgs(undefined, true, "opus", "high");
  expect(args.slice(args.indexOf("--model"), args.indexOf("--model") + 2)).toEqual(["--model", "opus"]);
  expect(args.slice(-2)).toEqual(["--effort", "high"]);
});

it("rejects unknown models and invalid effort before spawning", async () => {
  const spawn = vi.fn();
  const provider = new ClaudeCodeCLI(spawn);
  await expect(provider.complete("test", { model: "--tools" })).rejects.toThrow("Unknown Claude model");
  expect(() => claudeArgs(undefined, false, "haiku", "--tools" as "low")).toThrow("Unknown thinking effort");
  expect(spawn).not.toHaveBeenCalled();
});
