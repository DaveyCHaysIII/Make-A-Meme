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
 * render targets were made, and composites done, after the first step (which may set
 * things up).
 */
async function workDuringDrag(page: Page, from: [number, number], by: [number, number]): Promise<{ targets: number; composites: number }> {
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
  const made = { targets: (await hooks(page).renderTargets()) - targets, composites: (await hooks(page).composites()) - composites };
  await page.mouse.up();
  return made;
}

async function targetsMadeDuringDrag(page: Page, from: [number, number], by: [number, number]): Promise<number> {
  return (await workDuringDrag(page, from, by)).targets;
}

/** The middle of one of the crop frame's handles, on the page. */
async function cropHandle(page: Page, handle: string): Promise<[number, number]> {
  const box = (await page.getByTestId(`crop-handle-${handle}`).boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2];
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

/*
 * #102 regression: dragging the frame out past the canvas grew the region the screen
 * composites with it, so every step made two new canvas-sized GPU buffers and composited
 * every layer into them. On a 4148 × 3319 photo that was slow and took gigabytes of GPU
 * memory. Only the frame changes, so nothing needs compositing at all.
 */
test("dragging a crop handle out past the canvas neither allocates nor composites each frame", async ({ page }) => {
  await page.keyboard.press("c");
  // Corner out past the bottom right, with and without Shift.
  expect(await workDuringDrag(page, await cropHandle(page, "se"), [240, 160])).toEqual({ targets: 0, composites: 0 });
  await page.keyboard.down("Shift");
  expect(await workDuringDrag(page, await cropHandle(page, "se"), [160, 80])).toEqual({ targets: 0, composites: 0 });
  await page.keyboard.up("Shift");
  // Edges out past the top left: the frame's origin goes negative.
  expect(await workDuringDrag(page, await cropHandle(page, "w"), [-200, 0])).toEqual({ targets: 0, composites: 0 });
  expect(await workDuringDrag(page, await cropHandle(page, "n"), [0, -150])).toEqual({ targets: 0, composites: 0 });
  // And back in again.
  expect(await workDuringDrag(page, await cropHandle(page, "nw"), [150, 100])).toEqual({ targets: 0, composites: 0 });
  const frame = (await hooks(page).crop())!;
  expect(frame.x).toBeLessThan(0);
  expect(frame.x + frame.width).toBeGreaterThan(400);
});

test("moving the crop frame off the canvas, and further, neither allocates nor composites each frame", async ({ page }) => {
  await page.keyboard.press("c");
  await workDuringDrag(page, await cropHandle(page, "se"), [-200, -150]);
  const inside = await pagePoint(page, 100, 75);
  expect(await workDuringDrag(page, inside, [-300, -200])).toEqual({ targets: 0, composites: 0 });
  const frame = (await hooks(page).crop())!;
  expect(frame.x + frame.width).toBeLessThanOrEqual(0);
  // Wholly off the canvas: dragged further out, and back over it.
  const [x, y] = await pagePoint(page, frame.x + frame.width / 2, frame.y + frame.height / 2);
  expect(await workDuringDrag(page, [x, y], [-80, 60])).toEqual({ targets: 0, composites: 0 });
  const [x2, y2] = await pagePoint(page, frame.x - 80 + frame.width / 2, frame.y + 60 + frame.height / 2);
  expect(await workDuringDrag(page, [x2, y2], [400, 200])).toEqual({ targets: 0, composites: 0 });
});

test("a layer hanging off the canvas still shows where the frame is dragged out over it", async ({ page }) => {
  // The photo moved half off the right edge: the region grows to take it in, once.
  const api = hooks(page);
  await page.keyboard.press("v");
  await targetsMadeDuringDrag(page, await pagePoint(page, 200, 150), [200, 0]);
  await page.keyboard.press("c");
  expect(await workDuringDrag(page, await cropHandle(page, "e"), [240, 0])).toEqual({ targets: 0, composites: 0 });
  const frame = (await api.crop())!;
  expect(frame.x + frame.width).toBeGreaterThan(500);
  // What export takes there is the photo, not transparency.
  const out = await api.readOutput();
  const o = (150 * out.width + 500) * 4;
  expect(out.data[o + 3]).toBe(255);
});

test("a layer far off the canvas shows on screen once the frame is dragged over it", async ({ page }) => {
  const api = hooks(page);
  // Past the reach (half the canvas's longer side): the screen leaves it out at first.
  await api.addRawLayer(solid(50, 50, [0, 200, 0, 255]), { name: "far", transform: { x: 1000, y: 150, scaleX: 1, scaleY: 1, rotation: 0 } });
  const before = await api.screenRegion();
  expect(before.x + before.width).toBeLessThan(975);
  // Zoomed out, so the drag fits on the page.
  for (let i = 0; i < 3; i++) await page.keyboard.press("Control+Minus");
  await page.keyboard.press("c");
  // Out to just short of it: nothing to composite.
  const [hx, hy] = await cropHandle(page, "e");
  const zoom = (await api.view()).zoom;
  expect(await workDuringDrag(page, [hx, hy], [560 * zoom, 0])).toEqual({ targets: 0, composites: 0 });
  expect(await api.screenRegion()).toEqual(before);
  // On over it: the screen takes it in, as export does.
  await workDuringDrag(page, await cropHandle(page, "e"), [100 * zoom, 0]);
  const frame = (await api.crop())!;
  expect(frame.x + frame.width).toBeGreaterThan(1025);
  const after = await api.screenRegion();
  expect(after.x + after.width).toBeGreaterThanOrEqual(1025);
  const out = await api.readOutput();
  expect(out.data[(150 * out.width + 1000) * 4 + 1]).toBe(200);
});
