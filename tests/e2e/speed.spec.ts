/**
 * The speed pass (M7): a drag must not allocate GPU buffers every frame. Each allocation
 * checks for errors, which makes the page wait until the GPU has finished everything
 * queued before it: on a 4K canvas that can cost a frame on its own.
 */
import { type Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { hooks, openApp, openWithDialog, pngFile } from "./helpers/fixtures";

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
  return (await madeDuringDrag(page, from, by)).targets;
}

/** As targetsMadeDuringDrag, also counting composites. With `back`, the drag returns to where it started. */
async function madeDuringDrag(
  page: Page,
  from: [number, number],
  by: [number, number],
  back = false,
): Promise<{ targets: number; composites: number }> {
  const api = hooks(page);
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(from[0] + by[0] / 8, from[1] + by[1] / 8);
  await drawn(page);
  const targets = await api.renderTargets();
  const composites = await api.composites();
  const steps = back ? [2, 3, 4, 5, 6, 7, 8, 6, 4, 2, 1, 0] : [2, 3, 4, 5, 6, 7, 8];
  for (const i of steps) {
    await page.mouse.move(from[0] + (by[0] * i) / 8, from[1] + (by[1] * i) / 8);
    await drawn(page);
  }
  const made = { targets: (await api.renderTargets()) - targets, composites: (await api.composites()) - composites };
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

test("dragging the crop frame out past the canvas, and back, neither allocates nor composites each frame", async ({ page }) => {
  // The bug: the screen's composite grew with the frame, so every frame of a drag out into
  // the transparent area made two canvas-sized buffers (GBs of GPU memory on a big photo).
  await page.keyboard.press("c");
  const centre = async (h: string): Promise<[number, number]> => {
    const b = (await page.getByTestId(`crop-handle-${h}`).boundingBox())!;
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  // Each handle out by up to 80 canvas px and back.
  for (const [h, by] of [
    ["se", [80, 60]],
    ["nw", [-80, -60]],
    ["e", [80, 0]],
    ["n", [0, -60]],
  ] as const) {
    expect(await madeDuringDrag(page, await centre(h), [by[0], by[1]], true), h).toEqual({ targets: 0, composites: 0 });
  }
  // Moving the whole frame out past a corner, then back.
  expect(await madeDuringDrag(page, await pagePoint(page, 200, 150), [90, 70], true)).toEqual({ targets: 0, composites: 0 });
  // Frame drags still change the frame.
  const handle = await centre("e");
  await page.mouse.move(...handle);
  await page.mouse.down();
  await page.mouse.move(handle[0] + 50, handle[1], { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => hooks(page).crop()).toEqual({ x: 0, y: 0, width: 450, height: 300, enabled: true });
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
