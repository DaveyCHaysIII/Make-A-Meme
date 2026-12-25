import { type Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { hooks, openApp, rings, solid, toPng, type RawImage } from "./helpers/fixtures";

/**
 * The crop frame (#102): it decides what Copy and Save take, and changes nothing else.
 * The fixture is a 400 × 300 canvas: red on the left half, blue on the right.
 */
const W = 400;
const H = 300;
const RED: [number, number, number, number] = [220, 30, 30, 255];
const BLUE: [number, number, number, number] = [30, 60, 220, 255];

test.beforeEach(async ({ page }) => {
  await openApp(page);
  const api = hooks(page);
  await api.newDocument(W, H);
  await api.addRawLayer(solid(W / 2, H, RED), { name: "red", transform: { x: W / 4, y: H / 2, scaleX: 1, scaleY: 1, rotation: 0 } });
  await api.addRawLayer(solid(W / 2, H, BLUE), { name: "blue", transform: { x: (3 * W) / 4, y: H / 2, scaleX: 1, scaleY: 1, rotation: 0 } });
});

/** A document point's position on the page. */
async function pagePoint(page: Page, x: number, y: number): Promise<[number, number]> {
  const box = (await page.getByTestId("canvas").boundingBox())!;
  const view = await hooks(page).view();
  return [box.x + x * view.zoom + view.offsetX, box.y + y * view.zoom + view.offsetY];
}

/** Drags from one document point to another, in steps, as a person would. */
async function dragDoc(page: Page, from: [number, number], to: [number, number], modifiers: "Shift"[] = []) {
  for (const m of modifiers) await page.keyboard.down(m);
  await page.mouse.move(...(await pagePoint(page, ...from)));
  await page.mouse.down();
  await page.mouse.move(...(await pagePoint(page, ...to)), { steps: 5 });
  await page.mouse.up();
  for (const m of modifiers) await page.keyboard.up(m);
}

/** Drags one of the frame's handles to a document point. */
async function dragHandle(page: Page, handle: string, to: [number, number], modifiers: "Shift"[] = []) {
  const box = (await page.getByTestId(`crop-handle-${handle}`).boundingBox())!;
  for (const m of modifiers) await page.keyboard.down(m);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(...(await pagePoint(page, ...to)), { steps: 5 });
  await page.mouse.up();
  for (const m of modifiers) await page.keyboard.up(m);
}

function pixel(img: RawImage, x: number, y: number): number[] {
  const o = (y * img.width + x) * 4;
  return img.data.slice(o, o + 4);
}

const layerTransforms = async (page: Page) => {
  const api = hooks(page);
  return Promise.all(["red", "blue"].map(async (n) => ((await api.layer(n)) as unknown as { transform: unknown }).transform));
};

test("dragging an edge crops what Copy takes, and nothing else changes; undo brings the whole canvas back", async ({ page }) => {
  const api = hooks(page);
  const before = await layerTransforms(page);
  await page.keyboard.press("c");
  await expect(page.getByTestId("crop-overlay")).toBeVisible();
  // No frame yet: the tool shows one around the canvas, and Copy takes the canvas.
  expect(await api.crop()).toBeNull();
  await dragHandle(page, "e", [W / 2, H / 2]);

  expect(await api.crop()).toEqual({ x: 0, y: 0, width: W / 2, height: H, enabled: true });
  const out = await api.readOutput();
  expect([out.width, out.height]).toEqual([W / 2, H]);
  expect(pixel(out, 10, 10)).toEqual(RED);
  expect(pixel(out, W / 2 - 1, H - 1)).toEqual(RED);
  await expect(page.getByTestId("doc-size")).toHaveText("200 × 300 (cropped)");
  await expect(page.getByTestId("crop-row-size")).toHaveText("200 × 300");
  // The picture itself is untouched (ADR 9).
  expect(await layerTransforms(page)).toEqual(before);
  expect(await api.layerNames()).toEqual(["red", "blue"]);

  await page.keyboard.press("Control+z");
  expect(await api.crop()).toBeNull();
  await expect(page.getByTestId("doc-size")).toHaveText("400 × 300");
  await page.keyboard.press("Control+y");
  expect((await api.crop())?.width).toBe(W / 2);
});

test("dragging inside the frame moves it; Shift keeps the move to one axis", async ({ page }) => {
  const api = hooks(page);
  await page.keyboard.press("c");
  await dragHandle(page, "e", [100, H / 2]);
  await dragDoc(page, [50, 150], [350, 160], ["Shift"]);
  expect(await api.crop()).toEqual({ x: 300, y: 0, width: 100, height: H, enabled: true });
  expect(pixel(await api.readOutput(), 50, 150)).toEqual(BLUE);
  expect(await api.undoLabel()).toBe("Move crop frame");
});

test("the frame can grow past the canvas: the extra space is transparent", async ({ page }) => {
  const api = hooks(page);
  await page.keyboard.press("c");
  await dragHandle(page, "se", [W + 100, H + 50]);
  expect(await api.crop()).toEqual({ x: 0, y: 0, width: W + 100, height: H + 50, enabled: true });
  const out = await api.readOutput();
  expect([out.width, out.height]).toEqual([W + 100, H + 50]);
  expect(pixel(out, W - 1, H - 1)).toEqual(BLUE);
  expect(pixel(out, W + 50, 10)[3]).toBe(0);
  expect(pixel(out, 10, H + 20)[3]).toBe(0);
});

test("Shift on a corner keeps the frame's shape", async ({ page }) => {
  const api = hooks(page);
  await page.keyboard.press("c");
  await dragHandle(page, "se", [200, 100], ["Shift"]);
  const c = (await api.crop())!;
  expect(c.width / c.height).toBeCloseTo(W / H, 1);
  expect([c.x, c.y]).toEqual([0, 0]);
});

test("the eye turns the frame off and on: it keeps its place, and Copy takes the whole canvas while it's off", async ({ page }) => {
  const api = hooks(page);
  await page.keyboard.press("c");
  await dragHandle(page, "w", [W / 2, H / 2]);
  const frame = { x: W / 2, y: 0, width: W / 2, height: H };

  // The Layers panel's pinned row, without leaving the Crop tool.
  await page.getByTestId("crop-row-toggle").click();
  expect(await api.crop()).toEqual({ ...frame, enabled: false });
  await expect(page.getByTestId("crop-row")).toHaveAttribute("data-enabled", "false");
  await expect(page.getByTestId("crop-toggle")).toHaveAttribute("aria-pressed", "false");
  const whole = await api.readOutput();
  expect([whole.width, whole.height]).toEqual([W, H]);
  await expect(page.getByTestId("doc-size")).toHaveText("400 × 300");
  await expect(page.getByTestId("crop-hint")).toContainText("off");

  // The tool bar's toggle does the same.
  await page.getByTestId("crop-toggle").click();
  expect(await api.crop()).toEqual({ ...frame, enabled: true });
  expect(pixel(await api.readOutput(), 0, 0)).toEqual(BLUE);
  expect(await api.undoLabel()).toBe("Turn crop frame on");
});

test("the pinned row selects the Crop tool, and works from any tool", async ({ page }) => {
  const api = hooks(page);
  await expect(page.getByTestId("crop-row")).toBeVisible();
  await page.keyboard.press("v");
  // Turning it on from the Move tool makes a frame around the canvas.
  await page.getByTestId("crop-row-toggle").click();
  expect(await api.crop()).toEqual({ x: 0, y: 0, width: W, height: H, enabled: true });
  await expect(page.getByTestId("tool-move")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("crop-row").click();
  await expect(page.getByTestId("tool-crop")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("crop-row")).toHaveClass(/selected/);
});

test("width and height can be typed; Reset puts the frame back around the canvas", async ({ page }) => {
  const api = hooks(page);
  await page.keyboard.press("c");
  await page.getByTestId("crop-width").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("120");
  await page.keyboard.press("Enter");
  expect(await api.crop()).toEqual({ x: 0, y: 0, width: 120, height: H, enabled: true });
  await page.getByTestId("crop-height").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("80");
  await page.keyboard.press("Enter");
  expect(await api.crop()).toEqual({ x: 0, y: 0, width: 120, height: 80, enabled: true });
  await expect(page.getByTestId("crop-width")).toHaveText("120");

  await page.getByTestId("crop-reset").click();
  expect(await api.crop()).toEqual({ x: 0, y: 0, width: W, height: H, enabled: true });
  expect(await api.undoLabel()).toBe("Reset crop frame");
  // Reset leaves the frame off if it was off.
  await page.getByTestId("crop-toggle").click();
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  expect((await api.crop())?.width).toBe(120);
});

test("Copy takes the frame and says so", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.keyboard.press("c");
  await dragHandle(page, "s", [W / 2, 100]);
  await page.keyboard.press("Control+Shift+c");
  await expect(page.getByTestId("status")).toContainText("Copied the meme (400 × 100, cropped)");
});

test("Escape while dragging the frame puts it back", async ({ page }) => {
  const api = hooks(page);
  await page.keyboard.press("c");
  const box = (await page.getByTestId("crop-handle-e").boundingBox())!;
  await page.mouse.move(box.x + 5, box.y + 5);
  await page.mouse.down();
  await page.mouse.move(...(await pagePoint(page, 100, 150)), { steps: 3 });
  await expect(page.getByTestId("crop-row-size")).toHaveText("100 × 300");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await api.crop()).toBeNull();
  await expect(page.getByTestId("crop-row-size")).toHaveText("400 × 300");
});

test("Ctrl+0 fits the frame when it's on", async ({ page }) => {
  const api = hooks(page);
  await page.keyboard.press("c");
  await dragHandle(page, "e", [100, 150]);
  await page.keyboard.press("Control+0");
  const view = await api.view();
  const box = (await page.getByTestId("canvas").boundingBox())!;
  // The frame (0..100 across) is centred in the window.
  const left = view.offsetX;
  const right = view.offsetX + 100 * view.zoom;
  expect(Math.abs(left - (box.width - right))).toBeLessThan(2);
});

test("a new canvas, or deleting the last layer, clears the frame", async ({ page }) => {
  const api = hooks(page);
  await page.keyboard.press("c");
  await dragHandle(page, "e", [100, 150]);
  await api.selectLayer("red");
  await page.keyboard.press("Delete");
  await api.selectLayer("blue");
  await page.keyboard.press("Delete");
  expect(await api.crop()).toBeNull();
  // Undo brings the frame back with the layers.
  await page.keyboard.press("Control+z");
  expect((await api.crop())?.width).toBe(100);
});

test("golden: Copy takes the frame, past the canvas too", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(96, 64);
  await api.addRawLayer(rings(64), { transform: { x: 48, y: 32, scaleX: 1, scaleY: 1, rotation: 0 } });
  // Hangs off the right edge: the frame past the canvas takes the rest of it.
  await api.addRawLayer(rings(40), { transform: { x: 100, y: 20, scaleX: 1, scaleY: 1, rotation: 0 } });
  await page.keyboard.press("c");
  await page.getByTestId("crop-width").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("130");
  await page.keyboard.press("Enter");
  expect(await toPng(page, await api.readOutput())).toMatchSnapshot("crop-output.png");
});

test("golden: the Crop tool darkens what's outside the frame, and shows layers hanging off the canvas", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 370 });
  await page.keyboard.press("Tab"); // canvas only
  const api = hooks(page);
  await api.newDocument(200, 120);
  await api.addRawLayer(rings(100), { transform: { x: 100, y: 60, scaleX: 1, scaleY: 1, rotation: 0 } });
  await api.addRawLayer(rings(60), { transform: { x: 200, y: 20, scaleX: 1, scaleY: 1, rotation: 0 } });
  await page.keyboard.press("c");
  await page.getByTestId("crop-width").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("150");
  await page.keyboard.press("Enter");
  await api.render();
  // The hint's text depends on the machine's fonts; the frame and handles don't.
  await expect(page.getByTestId("canvas")).toHaveScreenshot("crop-viewport.png", { mask: [page.getByTestId("crop-hint")] });
});

test("the frame has its own look: brackets, not the Move tool's square handles (#111)", async ({ page }) => {
  await page.keyboard.press("c");
  const overlay = page.getByTestId("crop-overlay");
  await expect(overlay).toHaveClass(/\bcrop\b/);
  // Eight marks, one per handle: L-shaped brackets at the corners, bars on the edges.
  await expect(overlay.locator(".crop-mark")).toHaveCount(8);
  await expect(overlay.locator(".handle")).toHaveCount(0);
  const corner = await overlay.locator(".crop-mark").first().getAttribute("d");
  expect(corner?.match(/L/g)).toHaveLength(2);
  // And it isn't drawn in the accent colour the Move tool uses.
  const stroke = await overlay.locator(".crop-outline").evaluate((el) => getComputedStyle(el).stroke);
  const accent = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.color = "var(--accent)";
    document.body.append(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    return c;
  });
  expect(stroke).not.toBe(accent);
});

test("the thirds grid is a toggle in the Crop tool bar, remembered after a restart (#111)", async ({ page }) => {
  await page.keyboard.press("c");
  const toggle = page.getByTestId("crop-grid-toggle");
  await expect(page.getByTestId("crop-grid")).toHaveCount(0);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  const lines = page.getByTestId("crop-grid").locator("line");
  await expect(lines).toHaveCount(4);
  // The lines sit at a third and two thirds of the frame.
  const frame = (await page.getByTestId("crop-body").boundingBox())!;
  const xs = await lines.evaluateAll((ls) => ls.filter((l) => l.getAttribute("x1") === l.getAttribute("x2")).map((l) => Number(l.getAttribute("x1"))));
  const left = frame.x - (await page.getByTestId("crop-overlay").boundingBox())!.x;
  expect(xs.map((x) => (x - left) / frame.width)).toEqual([expect.closeTo(1 / 3, 2), expect.closeTo(2 / 3, 2)]);
  // Dragging an edge still works with the grid on, and the grid follows the frame.
  await dragHandle(page, "e", [300, 150]);
  expect((await hooks(page).crop())?.width).toBe(300);
  await expect(lines).toHaveCount(4);
  // Remembered after a restart, and turned off again.
  await openApp(page);
  await hooks(page).newDocument(W, H);
  await hooks(page).addRawLayer(solid(W, H, RED));
  await page.keyboard.press("c");
  await expect(page.getByTestId("crop-grid-toggle")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("crop-grid")).toBeVisible();
  await page.getByTestId("crop-grid-toggle").click();
  await expect(page.getByTestId("crop-grid")).toHaveCount(0);
});
