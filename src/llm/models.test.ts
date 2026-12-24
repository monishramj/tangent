import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { getModelChoice, MODELS, modelFor, setModelChoice } from "./models";
import { providerNames, setChoice } from "./registry";

beforeEach(() => localStorage.clear());

it("keeps the selectable models in sync with each Rust allowlist", () => {
  const rust = readFileSync("src-tauri/src/llm.rs", "utf8");
  for (const provider of providerNames) {
    const models = rust.match(new RegExp(`const ${provider.toUpperCase()}_MODELS: &\\[&str\\] = &\\[([^\\]]*)\\]`))?.[1];
    const ids = Array.from((models ?? "").matchAll(/"([^"]+)"/g), match => match[1]);
    expect(ids.sort()).toEqual(MODELS[provider].map(model => model.id).sort());
  }
});

it("uses the current provider's step override or the video model", () => {
  expect(modelFor("script")).toBe("sonnet");
  expect(modelFor("art")).toBe("haiku");
  expect(setModelChoice("claude", { main: "opus", steps: { art: "sonnet" } })).toBe(true);
  expect(modelFor("script")).toBe("opus");
  expect(modelFor("art")).toBe("sonnet");
  setChoice("codex");
  expect(modelFor("art")).toBe("gpt-6.2-sol");
  setModelChoice("codex", { main: "gpt-6.3-astra", steps: {} });
  expect(modelFor("art")).toBe("gpt-6.3-astra");
  setChoice("claude");
  expect(modelFor("art")).toBe("sonnet");
});

it("animates on Sonnet while the video model is the default, unless told otherwise", () => {
  expect(modelFor("motion")).toBe("sonnet");
  setModelChoice("claude", { main: "haiku", steps: { motion: "" } });
  expect(modelFor("motion")).toBe("haiku");
  setModelChoice("claude", { main: "opus", steps: {} });
  expect(modelFor("motion")).toBe("opus");
});

it("drops invalid models and unknown steps while keeping valid overrides", () => {
  localStorage.setItem("tangent.models", JSON.stringify({
    agy: { main: "opus", steps: { art: "sonnet", motion: "gemini-3.8-flash-high", unknown: "gemini-3.8-flash-high" } },
    claude: { main: "opus", steps: null },
  }));
  expect(getModelChoice("agy")).toEqual({ main: "gemini-3.8-flash-medium", steps: { motion: "gemini-3.8-flash-high" } });
  expect(getModelChoice("claude")).toEqual({ main: "opus", steps: {} });
});

it("handles malformed data and unavailable storage", () => {
  for (const raw of ["{", "null", "[]", '{"claude":11}']) {
    localStorage.setItem("tangent.models", raw);
    expect(getModelChoice("claude")).toEqual({ main: "haiku", steps: {} });
  }
  const read = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error(); });
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error(); });
  try {
    expect(modelFor("repair")).toBe("haiku");
    expect(setModelChoice("claude", { main: "opus", steps: {} })).toBe(false);
  } finally {
    read.mockRestore();
    write.mockRestore();
  }
});
