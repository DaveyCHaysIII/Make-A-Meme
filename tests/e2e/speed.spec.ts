/**
 * The speed pass (M7): a drag must not allocate GPU buffers every frame. Each allocation
 * checks for errors, which makes the page wait until the GPU has finished everything
 * queued before it: on a 4K canvas that can cost a frame on its own.
 */
import { type Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { hooks, openApp, openWithDialog, pngFile, solid } from "./helpers/fixtures";

async function pagePoint(page: Page, x: number, y: number): Promise<[number, number]> {
  const box = (await page.getByTestId("canvas").boundingBox())!;
  const v = await hooks(page).view();
  return [box.x + v.offsetX + x * v.zoom, box.y + v.offsetY + y * v.zoom];
}

/** Waits until a requested render has been drawn. */
const drawn = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

/**
 * Drags from `from` by `by` (page pixels) in 8 steps, drawing each, and returns how many
 * render targets were made after the first step (which may set things up).
 */
async function targetsMadeDuringDrag(page: Page, from: [number, number], by: [number, number]): Promise<number> {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(from[0] + by[0] / 8, from[1] + by[1] / 8);
  await drawn(page);
  const before = await hooks(page).renderTargets();
  for (let i = 2; i <= 8; i++) {
    await page.mouse.move(from[0] + (by[0] * i) / 8, from[1] + (by[1] * i) / 8);
    await drawn(page);
  }
  const made = (await hooks(page).renderTargets()) - before;
  await page.mouse.up();
  return made;
}

test.beforeEach(async ({ page }) => {
  await openApp(page);
  await openWithDialog(page, [await pngFile(page, "photo.png", 400, 300)]);
  await page.getByTestId("zoom-100").click();
});

async function cutOut(page: Page): Promise<void> {
  await page.keyboard.press("s");
  for (const [x, y] of [
    [100, 80],
    [300, 80],
    [300, 220],
    [100, 220],
    [100, 80],
  ] as const) {
    await page.mouse.click(...(await pagePoint(page, x, y)));
  }
  await expect.poll(async () => !!(await hooks(page).layer("photo"))?.cutout).toBe(true);
}

test("dragging a Scissors point reshapes the cut-out without allocating each frame", async ({ page }) => {
  await cutOut(page);
  expect(await targetsMadeDuringDrag(page, await pagePoint(page, 300, 220), [40, 30])).toBe(0);
});

test("a feathered cut-out reshapes without allocating each frame either", async ({ page }) => {
  await cutOut(page);
  await page.getByTestId("feather-slider").fill("20");
  await expect.poll(async () => (await hooks(page).layer("photo"))?.cutout?.feather).toBe(20);
  expect(await targetsMadeDuringDrag(page, await pagePoint(page, 300, 220), [40, 30])).toBe(0);
});

test("moving a layer, an adjustment slider and the crop frame don't allocate each frame", async ({ page }) => {
  await page.keyboard.press("v");
  expect(await targetsMadeDuringDrag(page, await pagePoint(page, 200, 150), [60, 20])).toBe(0);
  const slider = (await page.getByTestId("saturation-slider").boundingBox())!;
  expect(await targetsMadeDuringDrag(page, [slider.x + 10, slider.y + slider.height / 2], [slider.width - 20, 0])).toBe(0);
  await page.keyboard.press("c");
  const handle = (await page.getByTestId("crop-handle-se").boundingBox())!;
  expect(await targetsMadeDuringDrag(page, [handle.x + handle.width / 2, handle.y + handle.height / 2], [-60, -40])).toBe(0);
});

test("Ctrl+Shift+F shows frame timing in the status bar while something moves, and hides it", async ({ page }) => {
  await expect(page.getByTestId("frame-timing")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+F");
  const timing = page.getByTestId("frame-timing");
  await expect(timing).toBeVisible();
  await expect(timing).toContainText("CPU");
  // Moving a layer draws frame after frame: the rate shows.
  await page.keyboard.press("v");
  const [x, y] = await pagePoint(page, 200, 150);
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) {
    await page.mouse.move(x + i * 3, y + i);
    await drawn(page);
  }
  await expect(timing).toContainText(/\d+ fps · CPU \d+\.\d ms · GPU (n\/a|\d+\.\d ms)/);
  await page.mouse.up();
  await page.keyboard.press("Control+Shift+F");
  await expect(timing).toHaveCount(0);
});

test("dragging the crop frame out past the canvas doesn't allocate each frame (#115)", async ({ page }) => {
  // A big picture, shown small: each frame of the drag moves the frame's edge further out.
  const api = hooks(page);
  await api.newDocument(1024, 768);
  await api.addRawLayer(solid(1024, 768, [200, 60, 40, 255]));
  await page.getByTestId("zoom-fit").click();
  await page.keyboard.press("c");
  const handle = (await page.getByTestId("crop-handle-se").boundingBox())!;
  // Out past the bottom-right corner, into the transparent area.
  const made = await targetsMadeDuringDrag(page, [handle.x + handle.width / 2, handle.y + handle.height / 2], [80, 60]);
  // At most one step up in size (two buffers), not two buffers every frame.
  expect(made).toBeLessThanOrEqual(2);
  expect((await api.crop())!.width).toBeGreaterThan(1024);
});

test("dragging the crop frame back and forth across the canvas edge doesn't reallocate on every crossing (#115)", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(1024, 768);
  await api.addRawLayer(solid(1024, 768, [200, 60, 40, 255]));
  await page.getByTestId("zoom-fit").click();
  await page.keyboard.press("c");
  const handle = (await page.getByTestId("crop-handle-se").boundingBox())!;
  const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  // Out past the corner once (one step up in size is expected), then back and forth.
  await page.mouse.move(x + 30, y + 30);
  await drawn(page);
  const before = await api.renderTargets();
  for (let i = 0; i < 6; i++) {
    await page.mouse.move(x - 30, y - 30);
    await drawn(page);
    await page.mouse.move(x + 30, y + 30);
    await drawn(page);
  }
  expect(await api.renderTargets()).toBe(before);
  // Ending inside the canvas: about a second later the region shrinks back to it, once.
  await page.mouse.move(x - 30, y - 30);
  await page.mouse.up();
  await expect.poll(() => api.renderTargets(), { timeout: 5000 }).toBe(before + 2);
  await page.waitForTimeout(1500);
  expect(await api.renderTargets()).toBe(before + 2);
});
