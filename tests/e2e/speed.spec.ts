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

/**
 * Dragging the crop frame out past a big photo, into the transparent area around it: the
 * screen's region used to follow the frame pixel by pixel, so every frame remade two
 * photo-sized GPU buffers and composited the whole photo again (slow, and memory piled up
 * in WebView2). Now the region grows in big steps and a frame drag doesn't composite.
 */
test.describe("the crop frame on a big photo", () => {
  /** Drags like targetsMadeDuringDrag, counting render targets and composites after the first step. */
  async function costOfDrag(page: Page, from: [number, number], by: [number, number]): Promise<{ targets: number; composites: number }> {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(from[0] + by[0] / 8, from[1] + by[1] / 8);
    await drawn(page);
    const targets = await hooks(page).renderTargets();
    const composites = await hooks(page).composites();
    for (let i = 2; i <= 8; i++) {
      await page.mouse.move(from[0] + (by[0] * i) / 8, from[1] + (by[1] * i) / 8);
      await drawn(page);
    }
    const cost = { targets: (await hooks(page).renderTargets()) - targets, composites: (await hooks(page).composites()) - composites };
    await page.mouse.up();
    await drawn(page);
    return cost;
  }

  const handleCentre = async (page: Page, handle: string): Promise<[number, number]> => {
    const box = (await page.getByTestId(`crop-handle-${handle}`).boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2];
  };

  test.beforeEach(async ({ page }) => {
    const api = hooks(page);
    await api.newDocument(1600, 1200);
    await api.addNoiseLayer(1600, 1200, "big");
    await page.keyboard.press("c");
    // Zoomed out, so there is room around the photo to drag into.
    await page.keyboard.press("Control+-");
    await page.keyboard.press("Control+-");
    await drawn(page);
  });

  test("dragging a corner or an edge out past the photo neither allocates nor composites each frame", async ({ page }) => {
    const zoom = (await hooks(page).view()).zoom;
    // About 150 photo pixels out: within one step (200 here) of how far the region reaches.
    const out = 150 * zoom;
    expect(await costOfDrag(page, await handleCentre(page, "se"), [out, out])).toEqual({ targets: 0, composites: 0 });
    expect(await costOfDrag(page, await handleCentre(page, "nw"), [-out, -out])).toEqual({ targets: 0, composites: 0 });
    // The right edge, from about 150 out to about 190: still within that step.
    expect(await costOfDrag(page, await handleCentre(page, "e"), [40 * zoom, 0])).toEqual({ targets: 0, composites: 0 });
    const crop = (await hooks(page).crop())!;
    expect(crop.x).toBeLessThan(-100);
    expect(crop.y).toBeLessThan(-100);
    expect(crop.x + crop.width).toBeGreaterThan(1600 + 170);
  });

  test("dragging a long way out allocates only as the region steps out, and never composites", async ({ page }) => {
    const zoom = (await hooks(page).view()).zoom;
    // 800 photo pixels out, 100 per frame: four steps of 200 at most, two buffers each.
    const cost = await costOfDrag(page, await handleCentre(page, "e"), [800 * zoom, 0]);
    expect((await hooks(page).crop())!.width).toBeGreaterThan(1600 + 600);
    expect(cost.targets).toBeLessThanOrEqual(8);
    expect(cost.composites).toBeLessThanOrEqual(4);
  });

  test("moving the frame inside and out past the photo doesn't composite each frame", async ({ page }) => {
    // A smaller frame first, then drag it from the middle out across the right edge.
    const zoom = (await hooks(page).view()).zoom;
    await page.mouse.move(...(await handleCentre(page, "se")));
    await page.mouse.down();
    await page.mouse.move(...(await handleCentre(page, "se")).map((v) => v - 600 * zoom) as [number, number], { steps: 4 });
    await page.mouse.up();
    expect((await hooks(page).crop())!.width).toBeLessThan(1100);
    const box = (await page.getByTestId("canvas").boundingBox())!;
    const v = await hooks(page).view();
    const middle: [number, number] = [box.x + v.offsetX + 500 * zoom, box.y + v.offsetY + 500 * zoom];
    const cost = await costOfDrag(page, middle, [1200 * zoom, 0]);
    expect(cost.composites).toBeLessThanOrEqual(4);
    expect(cost.targets).toBeLessThanOrEqual(8);
    const crop = (await hooks(page).crop())!;
    expect(crop.x + crop.width).toBeGreaterThan(1600 + 300);
  });
});
