import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (p: string) => readFileSync(`${process.cwd()}/${p}`, "utf8");

it("dev CSP allows blob: fetches (player fixture) while the shipped CSP does not", () => {
  expect(read("vite.config.ts")).toMatch(/"connect-src": `[^`]*blob:`/);
  expect(JSON.parse(read("src-tauri/tauri.conf.json")).app.security.csp["connect-src"]).not.toContain("blob:");
});
