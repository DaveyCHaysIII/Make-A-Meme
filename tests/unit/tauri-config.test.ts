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
