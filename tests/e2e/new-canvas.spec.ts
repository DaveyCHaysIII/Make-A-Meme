import { type Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { hooks, openApp, solid } from "./helpers/fixtures";

test.beforeEach(async ({ page }) => openApp(page));

const dialog = (page: Page) => page.getByTestId("new-canvas");

/** The RGBA of the composited document at (x, y). */
async function pixel(page: Page, x: number, y: number): Promise<number[]> {
  const img = await hooks(page).readPixels();
  const i = (y * img.width + x) * 4;
  return Array.from(img.data).slice(i, i + 4);
}

test("Ctrl+N opens New canvas at 1920 × 1080, transparent; Create makes it an image layer (#85)", async ({ page }) => {
  const api = hooks(page);
  await page.keyboard.press("Control+n");
  await expect(dialog(page)).toBeVisible();
  await expect(page.getByTestId("canvas-width")).toHaveValue("1920");
  await expect(page.getByTestId("canvas-height")).toHaveValue("1080");
  await expect(page.getByTestId("canvas-transparent")).toBeChecked();
  await page.getByTestId("new-canvas-create").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByTestId("doc-size")).toHaveText("1920 × 1080");
  expect(await api.layerNames()).toEqual(["Blank canvas"]);
  expect(await api.selectedName()).toBe("Blank canvas");
  expect(await api.layer("Blank canvas")).toMatchObject({ width: 1920, height: 1080, transform: { x: 960, y: 540, scaleX: 1, scaleY: 1, rotation: 0 } });
  expect(await api.undoLabel()).toBe("New canvas");
});

test("the start screen's link and the Files panel button open it; a preset and a colour make a filled canvas", async ({ page }) => {
  const api = hooks(page);
  await page.getByTestId("new-canvas-hint").click();
  await expect(dialog(page)).toBeVisible();
  await page.getByTestId("new-canvas-cancel").click();
  await expect(dialog(page)).toHaveCount(0);

  await page.getByTestId("new-canvas-button").click();
  await page.getByTestId("canvas-preset-9x16").click();
  await expect(page.getByTestId("canvas-width")).toHaveValue("1080");
  await expect(page.getByTestId("canvas-height")).toHaveValue("1920");
  // Reading back 2 M pixels is slow in a test: check the colour on a smaller canvas.
  await page.getByTestId("canvas-width").fill("90");
  await page.getByTestId("canvas-height").fill("160");
  await page.getByTestId("canvas-colour").fill("#ff8800");
  await expect(page.getByTestId("canvas-filled")).toBeChecked();
  // Enter in a size field creates the canvas.
  await page.getByTestId("canvas-height").press("Enter");
  await expect(page.getByTestId("doc-size")).toHaveText("90 × 160");
  expect(await api.layerNames()).toEqual(["Background"]);
  expect(await pixel(page, 45, 80)).toEqual([255, 136, 0, 255]);
});

test("any size can be typed; out-of-range sizes are kept inside the limits", async ({ page }) => {
  await page.keyboard.press("Control+n");
  await page.getByTestId("canvas-width").fill("640");
  await page.getByTestId("canvas-height").fill("0");
  await expect(page.getByTestId("new-canvas-create")).toHaveText("Create 640 × 1");
  await page.getByTestId("canvas-height").fill("360.4");
  await page.getByTestId("new-canvas-create").click();
  await expect(page.getByTestId("doc-size")).toHaveText("640 × 360");
});

test("a new canvas replaces the current one as one undo step; Ctrl+Z brings everything back", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(400, 300);
  await api.addRawLayer(solid(400, 300, [50, 80, 130, 255]), { name: "photo" });
  await api.addRawLayer(solid(40, 30, [255, 0, 0, 255]), { name: "sticker" });
  const before = await api.readPixels();
  const depth = await api.undoDepth();
  await page.keyboard.press("Control+n");
  await page.getByTestId("canvas-width").fill("800");
  await page.getByTestId("canvas-height").fill("600");
  await page.getByTestId("canvas-filled").check();
  await page.keyboard.press("Enter");
  // The unsaved work is asked about first (M8); not saving it still leaves it on Ctrl+Z.
  await page.getByTestId("prompt-discard").click();
  await expect.poll(() => api.layerNames()).toEqual(["Background"]);
  await expect(page.getByTestId("doc-size")).toHaveText("800 × 600");
  expect(await api.undoDepth()).toBe(depth + 1);
  await page.keyboard.press("Control+z");
  expect(await api.layerNames()).toEqual(["photo", "sticker"]);
  await expect(page.getByTestId("doc-size")).toHaveText("400 × 300");
  expect(await api.readPixels()).toEqual(before);
  await page.keyboard.press("Control+y");
  expect(await api.layerNames()).toEqual(["Background"]);
});

test("the blank canvas is an ordinary image: it can be stretched, painted and deleted", async ({ page }) => {
  const api = hooks(page);
  await page.keyboard.press("Control+n");
  await page.getByTestId("canvas-width").fill("400");
  await page.getByTestId("canvas-height").fill("300");
  await page.keyboard.press("Enter");
  expect(await pixel(page, 200, 150)).toEqual([0, 0, 0, 0]);
  // Stretch it sideways by dragging its right-edge handle with the Move tool.
  const box = (await page.getByTestId("canvas").boundingBox())!;
  const view = await api.view();
  const edge = { x: box.x + 400 * view.zoom + view.offsetX, y: box.y + 150 * view.zoom + view.offsetY };
  await page.mouse.move(edge.x, edge.y);
  await page.mouse.down();
  await page.mouse.move(edge.x + 60, edge.y, { steps: 4 });
  await page.mouse.up();
  expect((await api.layer("Blank canvas"))!.transform.scaleX).toBeGreaterThan(1.05);
  // The Brush paints straight onto it (it isn't a text layer, so no separate Paint layer).
  await page.keyboard.press("b");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 10, { steps: 4 });
  await page.mouse.up();
  expect(await api.layerNames()).toEqual(["Blank canvas"]);
  expect((await api.layer("Blank canvas"))!.painted).toBe(true);
  // Deleting it empties the canvas, as for any last layer.
  await page.keyboard.press("v");
  await page.keyboard.press("Delete");
  await expect(page.getByTestId("empty-hint")).toBeVisible();
});

test("while the dialog is open, keys belong to it: Escape closes it and nothing else happens", async ({ page }) => {
  const api = hooks(page);
  await page.keyboard.press("Control+n");
  await page.getByTestId("canvas-width").fill("123");
  await page.keyboard.press("b");
  await expect(page.getByTestId("tool-move")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  expect(await api.layerNames()).toEqual([]);
  // A click outside closes it too.
  await page.keyboard.press("Control+n");
  await page.mouse.click(5, 400);
  await expect(dialog(page)).toHaveCount(0);
});
