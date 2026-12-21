import { type Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import type { Cutout } from "../../src/model/cutout";
import { referenceMask, type GrayImage } from "../../src/render/mask-reference";
import { hooks, openApp } from "./helpers/fixtures";
import { SHAPES, star } from "./helpers/shapes";

async function compare(page: Page, cutout: Cutout, w: number, h: number) {
  const raw = await hooks(page).readMask(cutout, w, h);
  const gpu: GrayImage = { width: raw.width, height: raw.height, data: Uint8Array.from(raw.data) };
  const cpu = referenceMask(cutout, w, h);
  expect([gpu.width, gpu.height]).toEqual([cpu.width, cpu.height]);
  let max = 0;
  let sum = 0;
  for (let i = 0; i < gpu.data.length; i++) {
    const d = Math.abs(gpu.data[i]! - cpu.data[i]!);
    max = Math.max(max, d);
    sum += d;
  }
  return { max, mean: sum / gpu.data.length, gpu, cpu };
}

test.beforeEach(async ({ page }) => openApp(page));

for (const [name, cutout] of Object.entries(SHAPES)) {
  test(`GPU mask matches CPU reference: ${name}`, async ({ page }) => {
    const { max, mean } = await compare(page, cutout, 64, 60);
    if (cutout.feather > 0) {
      // The blur stores 8-bit values between passes; filtering precision differs a little.
      expect(max).toBeLessThanOrEqual(8);
    } else {
      // Hard edges: a sample that lands exactly on an edge may go either way, so a pixel
      // can differ by one of its four samples, but no more.
      expect(max).toBeLessThanOrEqual(64);
    }
    expect(mean).toBeLessThan(0.5);
  });
}

test("a mask larger than the cap is drawn at reduced size", async ({ page }) => {
  const big: Cutout = { regions: [{ mode: "add", points: star(1500, 1000, 900, 400) }], feather: 0, invert: false };
  const raw = await hooks(page).readMask(big, 3000, 2000);
  expect([raw.width, raw.height]).toEqual([2048, 1365]);
});
