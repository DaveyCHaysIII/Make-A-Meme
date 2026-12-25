import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => JSON.parse(readFileSync(path, "utf8")) as { app: { windows: Record<string, unknown>[] } };

describe("Tauri window config", () => {
  // Platform configs replace the windows array whole, so the Linux file repeats the window.
  // It must match the main one except for native drag-and-drop (see src/platform/drop.ts).
  it("keeps the Linux window the same as the main one, apart from drag-and-drop", () => {
    const main = read("src-tauri/tauri.conf.json").app.windows;
    const linux = read("src-tauri/tauri.linux.conf.json").app.windows;
    expect(linux).toEqual(main.map((w) => ({ ...w, dragDropEnabled: true })));
    expect(main.every((w) => w.dragDropEnabled === false)).toBe(true);
  });
});

/**
 * The desktop app's Content Security Policy must let the page reach Tauri's IPC protocol.
 * When it doesn't, Tauri quietly falls back to a JSON channel that sends every byte as text,
 * and copying, pasting and opening big pictures crawls or hangs (#129).
 */
describe("Tauri security config", () => {
  const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")) as { app: { security: { csp: string } } };
  const csp = conf.app.security.csp;
  const directive = (name: string) =>
    csp
      .split(";")
      .map((d) => d.trim().split(/\s+/))
      .find(([n]) => n === name)
      ?.slice(1) ?? [];

  it("lets the page reach Tauri's IPC protocol on every platform", () => {
    expect(directive("connect-src")).toEqual(expect.arrayContaining(["ipc:", "http://ipc.localhost"]));
  });

  it("still allows nothing else from outside", () => {
    expect(directive("default-src")).toEqual(["'self'"]);
    expect(directive("connect-src").filter((s) => !["'self'", "ipc:", "http://ipc.localhost"].includes(s))).toEqual([]);
  });
});
