import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { dropFiles, openApp, pngFile } from "./helpers/fixtures";

const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };
// Matches vite.config.ts: CI names dev builds through MAKE_A_MEME_BUILD; local and release builds have none.
const build = process.env.MAKE_A_MEME_BUILD ?? "";
const title = build ? `Make-A-Meme ${version} (${build})` : `Make-A-Meme ${version}`;
const label = build ? `v${version} · ${build}` : `v${version}`;

test("the window title and status bar show the app version", async ({ page }) => {
  await openApp(page);
  await expect(page).toHaveTitle(title);
  const el = page.getByTestId("app-version");
  await expect(el).toHaveText(label);
  await expect(el).toHaveAttribute("title", title);
  // It sits at the right end of the status bar, clear of the document info.
  const bar = (await page.getByTestId("status").boundingBox())!;
  const box = (await el.boundingBox())!;
  expect(bar.x + bar.width - (box.x + box.width)).toBeLessThan(16);
});

test("the version stays visible on a narrow window with a long message", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await openApp(page);
  const names = Array.from({ length: 8 }, (_, i) => `a-rather-long-file-name-${i}.txt`);
  await dropFiles(page, "files-panel", [
    ...names.map((name) => ({ name, mimeType: "text/plain", buffer: Buffer.from("not an image") })),
    await pngFile(page, "ok.png", 640, 480),
  ]);
  await expect(page.getByTestId("status")).toHaveAttribute("data-layers", "1");
  await expect(page.getByTestId("status")).toContainText("Couldn't open:");
  const bar = (await page.getByTestId("status").boundingBox())!;
  const box = (await page.getByTestId("app-version").boundingBox())!;
  expect(box.width).toBeGreaterThan(20);
  expect(box.x + box.width).toBeLessThanOrEqual(bar.x + bar.width);
});
