import { type Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { dropFiles, hooks, openApp, openWithDialog, pngFile, solid } from "./helpers/fixtures";

/** Page coordinates of a document point, using the current view. */
async function pagePoint(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const box = (await page.getByTestId("canvas").boundingBox())!;
  const v = await hooks(page).view();
  return { x: box.x + v.offsetX + x * v.zoom, y: box.y + v.offsetY + y * v.zoom };
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, opts: { shift?: boolean } = {}) {
  await page.mouse.move(from.x, from.y);
  if (opts.shift) await page.keyboard.down("Shift");
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 3 });
  await page.mouse.up();
  if (opts.shift) await page.keyboard.up("Shift");
}

async function handleCenter(page: Page, name: string) {
  const b = (await page.getByTestId(`handle-${name}`).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** A 400×300 background plus a 100×50 sticker placed in the middle, at 100% zoom. */
async function setup(page: Page) {
  await openApp(page);
  await openWithDialog(page, [
    await pngFile(page, "bg.png", 400, 300),
    await pngFile(page, "sticker.png", 100, 50, solid(100, 50, [255, 200, 0, 255])),
  ]);
  await page.getByTestId("file-item").nth(1).dblclick();
  await page.getByTestId("zoom-100").click();
  await expect(page.getByTestId("zoom-value")).toHaveText("100%");
}

const sticker = (page: Page) => hooks(page).layer("sticker");

test.describe("layout", () => {
  test("tool bar on top, Files left, Layers right, canvas fills the middle", async ({ page }) => {
    await openApp(page);
    const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
    const toolbar = await box("toolbar");
    const files = await box("files-panel");
    const layers = await box("layers-panel");
    const viewport = await box("viewport");
    const status = await box("status");
    const vp = page.viewportSize()!;
    expect(toolbar.y).toBe(0);
    expect(toolbar.width).toBe(vp.width);
    expect(files.x).toBe(0);
    expect(layers.x + layers.width).toBe(vp.width);
    expect(viewport.x).toBeGreaterThan(files.x + files.width - 1);
    expect(viewport.x + viewport.width).toBeLessThanOrEqual(layers.x);
    expect(viewport.width).toBeGreaterThan(vp.width / 2);
    expect(status.y + status.height).toBe(vp.height);
    await expect(page.getByTestId("toolbar").getByRole("button")).toHaveCount(7 + 3);
  });

  test("every tool is in the bar; tools not built yet say when they arrive", async ({ page }) => {
    await openApp(page);
    for (const t of ["move", "scissors", "brush", "eraser", "text", "crop", "eyedropper"])
      await expect(page.getByTestId(`tool-${t}`)).toBeVisible();
    await page.getByTestId("tool-crop").click({ force: true }); // aria-disabled, but still clickable
    await expect(page.getByTestId("status")).toContainText("Crop arrives in M7");
    await expect(page.getByTestId("tool-move")).toHaveAttribute("aria-pressed", "true");
    for (const t of ["brush", "eraser", "eyedropper"]) {
      await page.getByTestId(`tool-${t}`).click();
      await expect(page.getByTestId(`tool-${t}`)).toHaveAttribute("aria-pressed", "true");
    }
    await page.getByTestId("tool-scissors").click();
    await expect(page.getByTestId("tool-scissors")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("t");
    await expect(page.getByTestId("tool-text")).toHaveAttribute("aria-pressed", "true");
  });

  test("Tab hides and shows the side panels", async ({ page }) => {
    await openApp(page);
    const before = (await page.getByTestId("viewport").boundingBox())!.width;
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("files-panel")).toBeHidden();
    await expect(page.getByTestId("layers-panel")).toBeHidden();
    expect((await page.getByTestId("viewport").boundingBox())!.width).toBeGreaterThan(before + 400);
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("files-panel")).toBeVisible();
    // With a button focused, Tab moves focus instead.
    await page.getByTestId("tool-move").focus();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("files-panel")).toBeVisible();
    await expect(page.getByTestId("tool-move")).not.toBeFocused();
  });

  test("side panels can be resized and keep their width after a reload", async ({ page }) => {
    await openApp(page);
    const r = (await page.getByTestId("resize-files").boundingBox())!;
    await drag(page, { x: r.x + 2, y: r.y + 100 }, { x: r.x + 82, y: r.y + 100 });
    const w = (await page.getByTestId("files-panel").boundingBox())!.width;
    expect(w).toBeCloseTo(280, -1);
    await page.reload();
    await expect(page.getByTestId("status")).toHaveAttribute("data-gl", "ok");
    expect((await page.getByTestId("files-panel").boundingBox())!.width).toBeCloseTo(w, 0);
  });
});

test.describe("zoom and pan", () => {
  test.beforeEach(async ({ page }) => setup(page));

  test("the wheel zooms toward the cursor", async ({ page }) => {
    const p = await pagePoint(page, 100, 80);
    await page.mouse.move(p.x, p.y);
    await page.mouse.wheel(0, -300);
    await expect.poll(async () => (await hooks(page).view()).zoom).toBeGreaterThan(1.3);
    // The document point under the cursor stays under the cursor.
    const after = await pagePoint(page, 100, 80);
    expect(after.x).toBeCloseTo(p.x, 0);
    expect(after.y).toBeCloseTo(p.y, 0);
    await page.mouse.wheel(0, 600);
    await expect.poll(async () => (await hooks(page).view()).zoom).toBeLessThan(1);
  });

  /** Sends wheel events like a touchpad's: small, fractional, sometimes sideways. */
  async function touchpad(page: Page, steps: { dx: number; dy: number; ctrl?: boolean }[], gapMs = 16): Promise<void> {
    const p = await pagePoint(page, 200, 150);
    await page.evaluate(
      async ({ steps, x, y, gapMs }) => {
        const area = document.querySelector("[data-testid=viewport]")!;
        for (const s of steps) {
          area.dispatchEvent(new WheelEvent("wheel", { deltaX: s.dx, deltaY: s.dy, deltaMode: 0, ctrlKey: !!s.ctrl, clientX: x, clientY: y, bubbles: true, cancelable: true }));
          await new Promise((r) => setTimeout(r, gapMs));
        }
      },
      { steps, x: p.x, y: p.y, gapMs },
    );
  }

  test("a touchpad's two-finger scroll pans, in both directions (#48)", async ({ page }) => {
    const v0 = await hooks(page).view();
    await touchpad(page, [
      { dx: 2.5, dy: 4.5 },
      { dx: 5, dy: 9 },
      // A fast flick's big whole steps stay part of the pan.
      { dx: 0, dy: 100 },
    ]);
    const v1 = await hooks(page).view();
    expect(v1.zoom).toBeCloseTo(v0.zoom, 5);
    expect(v1.offsetX - v0.offsetX).toBeCloseTo(-7.5, 5);
    expect(v1.offsetY - v0.offsetY).toBeCloseTo(-113.5, 5);
  });

  test("a pinch (Ctrl+wheel from a touchpad) zooms toward the fingers (#48)", async ({ page }) => {
    const p = await pagePoint(page, 200, 150);
    const z0 = (await hooks(page).view()).zoom;
    await touchpad(page, [
      { dx: 0, dy: -5, ctrl: true },
      { dx: 0, dy: -5.5, ctrl: true },
    ]);
    const z1 = (await hooks(page).view()).zoom;
    expect(z1 / z0).toBeCloseTo(Math.pow(1.01, 10.5), 3);
    const after = await pagePoint(page, 200, 150);
    expect(after.x).toBeCloseTo(p.x, 0);
    expect(after.y).toBeCloseTo(p.y, 0);
  });

  test("Ctrl+wheel with a mouse zooms too", async ({ page }) => {
    const z0 = (await hooks(page).view()).zoom;
    const p = await pagePoint(page, 200, 150);
    await page.mouse.move(p.x, p.y);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -100);
    await page.keyboard.up("Control");
    await expect.poll(async () => (await hooks(page).view()).zoom).toBeGreaterThan(z0 * 1.1);
  });

  test("zoom is limited to 5%–3200%", async ({ page }) => {
    const p = await pagePoint(page, 200, 150);
    await page.mouse.move(p.x, p.y);
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -2000);
    await expect(page.getByTestId("zoom-value")).toHaveText("3200%");
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 2000);
    await expect(page.getByTestId("zoom-value")).toHaveText("5.0%");
  });

  test("Space-drag and middle-drag pan", async ({ page }) => {
    const v0 = await hooks(page).view();
    const box = (await page.getByTestId("viewport").boundingBox())!;
    await page.keyboard.down("Space");
    await drag(page, { x: box.x + 20, y: box.y + 20 }, { x: box.x + 70, y: box.y + 50 });
    await page.keyboard.up("Space");
    const v1 = await hooks(page).view();
    expect(v1.offsetX - v0.offsetX).toBeCloseTo(50, 0);
    expect(v1.offsetY - v0.offsetY).toBeCloseTo(30, 0);

    await page.mouse.move(box.x + 100, box.y + 100);
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(box.x + 90, box.y + 120, { steps: 3 });
    await page.mouse.up({ button: "middle" });
    const v2 = await hooks(page).view();
    expect(v2.offsetX - v1.offsetX).toBeCloseTo(-10, 0);
    // Panning doesn't move layers.
    expect((await sticker(page))?.transform).toMatchObject({ x: 200, y: 150 });
  });

  test("Ctrl+0 fits, Ctrl+1 and the 100% button show actual size", async ({ page }) => {
    await page.keyboard.press("Control+0");
    const fit = (await hooks(page).view()).zoom;
    expect(fit).toBeGreaterThan(1.5); // a small image is enlarged to fit
    await page.keyboard.press("Control+1");
    await expect(page.getByTestId("zoom-value")).toHaveText("100%");
    await page.getByTestId("zoom-fit").click();
    expect((await hooks(page).view()).zoom).toBeCloseTo(fit);
  });
});

test.describe("move tool", () => {
  test.beforeEach(async ({ page }) => setup(page));

  test("click selects the topmost layer, drag moves it as one undo step", async ({ page }) => {
    expect(await hooks(page).selectedName()).toBe("sticker");
    // Click the background outside the sticker: selects bg.
    const bgPoint = await pagePoint(page, 20, 20);
    await page.mouse.click(bgPoint.x, bgPoint.y);
    expect(await hooks(page).selectedName()).toBe("bg");

    const depth = await hooks(page).undoDepth();
    await drag(page, await pagePoint(page, 200, 150), await pagePoint(page, 260, 190));
    expect(await hooks(page).selectedName()).toBe("sticker");
    expect((await sticker(page))?.transform).toMatchObject({ x: 260, y: 190 });
    expect(await hooks(page).undoDepth()).toBe(depth + 1);
    await page.keyboard.press("Control+z");
    expect((await sticker(page))?.transform).toMatchObject({ x: 200, y: 150 });
  });

  test("clicking outside every layer deselects", async ({ page }) => {
    const box = (await page.getByTestId("viewport").boundingBox())!;
    await page.mouse.click(box.x + 5, box.y + 5);
    expect(await hooks(page).selectedName()).toBeNull();
    await expect(page.getByTestId("transform-overlay")).toHaveCount(0);
  });

  test("Shift-drag moves along one axis only", async ({ page }) => {
    await drag(page, await pagePoint(page, 200, 150), await pagePoint(page, 260, 160), { shift: true });
    expect((await sticker(page))?.transform).toMatchObject({ x: 260, y: 150 });
  });

  test("a corner handle scales from the opposite corner; Shift keeps the aspect ratio", async ({ page }) => {
    // Sticker spans x 150..250, y 125..175.
    await drag(page, await handleCenter(page, "se"), await pagePoint(page, 350, 275));
    let t = (await sticker(page))!.transform;
    expect(t.scaleX).toBeCloseTo(2, 1);
    expect(t.scaleY).toBeCloseTo(3, 1);
    expect(t.x - 100 * t.scaleX / 2).toBeCloseTo(150, 0); // left edge unchanged

    await page.keyboard.press("Control+z");
    await drag(page, await handleCenter(page, "se"), await pagePoint(page, 350, 200), { shift: true });
    t = (await sticker(page))!.transform;
    expect(t.scaleX).toBeCloseTo(t.scaleY, 3);
  });

  test("the rotate handle rotates; Shift snaps to 15°", async ({ page }) => {
    const h = await handleCenter(page, "rotate");
    const c = await pagePoint(page, 200, 150);
    const r = Math.hypot(h.x - c.x, h.y - c.y);
    const a = (-90 + 40) * (Math.PI / 180); // 40° clockwise from straight up
    await drag(page, h, { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) }, { shift: true });
    const deg = ((await sticker(page))!.transform.rotation * 180) / Math.PI;
    expect(deg).toBeCloseTo(45, 3);
    await expect(page.getByTestId("transform-readout")).toContainText("45°");
  });

  test("arrow keys nudge (Shift = 10 px), and a run of nudges is one undo step", async ({ page }) => {
    const depth = await hooks(page).undoDepth();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Shift+ArrowDown");
    expect((await sticker(page))?.transform).toMatchObject({ x: 202, y: 160 });
    expect(await hooks(page).undoDepth()).toBe(depth + 1);
    await page.keyboard.press("Control+z");
    expect((await sticker(page))?.transform).toMatchObject({ x: 200, y: 150 });
  });

  test("flip and reset", async ({ page }) => {
    await page.getByTestId("flip-h").click();
    expect((await sticker(page))?.transform.scaleX).toBe(-1);
    await page.getByTestId("flip-v").click();
    expect((await sticker(page))?.transform.scaleY).toBe(-1);
    await page.getByTestId("reset-transform").click();
    expect((await sticker(page))?.transform).toMatchObject({ scaleX: 1, scaleY: 1, rotation: 0, x: 200, y: 150 });
  });

  test("Escape during a drag cancels it", async ({ page }) => {
    const from = await pagePoint(page, 200, 150);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 80, from.y + 40, { steps: 3 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    expect((await sticker(page))?.transform).toMatchObject({ x: 200, y: 150 });
  });

  test("losing pointer capture mid-drag ends the drag and the canvas keeps working", async ({ page }) => {
    const from = await pagePoint(page, 200, 150);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, from.y, { steps: 3 });
    // As when another window takes the mouse: capture goes, no pointerup arrives.
    await page.evaluate(() => {
      const area = document.querySelector('[data-testid="viewport"]')!;
      area.dispatchEvent(new PointerEvent("lostpointercapture", { pointerId: 1, bubbles: true }));
    });
    expect((await sticker(page))?.transform).toMatchObject({ x: 200, y: 150 });
    await page.mouse.up();
    await drag(page, from, { x: from.x + 30, y: from.y });
    expect((await sticker(page))?.transform).toMatchObject({ x: 230, y: 150 });
  });

  test("nudges after a pause are a separate undo step", async ({ page }) => {
    const depth = await hooks(page).undoDepth();
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(1100);
    await page.keyboard.press("ArrowRight");
    expect(await hooks(page).undoDepth()).toBe(depth + 2);
  });

  test("dragging a file from the Files panel places it at the drop point", async ({ page }) => {
    const target = await pagePoint(page, 80, 60);
    const box = (await page.getByTestId("canvas").boundingBox())!;
    await page.getByTestId("file-item").nth(1).dragTo(page.getByTestId("viewport"), {
      targetPosition: { x: target.x - box.x, y: target.y - box.y },
    });
    await expect(page.getByTestId("status")).toHaveAttribute("data-layers", "3");
    const layers = await hooks(page).layerNames();
    expect(layers).toEqual(["bg", "sticker", "sticker"]);
    expect(await hooks(page).selectedName()).toBe("sticker");
  });

  test("Escape cancels dragging a file from the Files panel", async ({ page }) => {
    const item = (await page.getByTestId("file-item").nth(1).boundingBox())!;
    const canvas = (await page.getByTestId("canvas").boundingBox())!;
    await page.mouse.move(item.x + 20, item.y + 20);
    await page.mouse.down();
    await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2, { steps: 5 });
    await expect(page.getByTestId("file-drag-ghost")).toHaveClass(/over-canvas/);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("file-drag-ghost")).toHaveCount(0);
    await page.mouse.up();
    await expect(page.getByTestId("status")).toHaveAttribute("data-layers", "2");
  });

  test("a drag whose button came up outside the window drops nothing", async ({ page }) => {
    const item = (await page.getByTestId("file-item").nth(1).boundingBox())!;
    const canvas = (await page.getByTestId("canvas").boundingBox())!;
    const [cx, cy] = [canvas.x + canvas.width / 2, canvas.y + canvas.height / 2];
    await page.mouse.move(item.x + 20, item.y + 20);
    await page.mouse.down();
    await page.mouse.move(cx, cy, { steps: 5 });
    await expect(page.getByTestId("file-drag-ghost")).toHaveClass(/over-canvas/);
    // The pointer comes back over the canvas with no button held: the release was elsewhere.
    await page.evaluate(
      ([x, y]) =>
        window.dispatchEvent(
          new PointerEvent("pointermove", { pointerId: 1, isPrimary: true, buttons: 0, clientX: x, clientY: y, bubbles: true }),
        ),
      [cx + 5, cy + 5],
    );
    await expect(page.getByTestId("file-drag-ghost")).toHaveCount(0);
    await page.mouse.up();
    await expect(page.getByTestId("status")).toHaveAttribute("data-layers", "2");
  });
});

test.describe("files panel", () => {
  test.beforeEach(async ({ page }) => setup(page));
  const items = (page: Page) => page.getByTestId("file-item");

  test("click selects a file; Delete removes it and every layer placed from it", async ({ page }) => {
    await items(page).nth(0).click();
    await expect(items(page).nth(0)).toHaveClass(/selected/);
    // Only one thing is selected: choosing a file deselects the layer.
    expect(await hooks(page).selectedName()).toBeNull();
    await page.keyboard.press("Delete");
    expect(await hooks(page).fileNames()).toEqual(["sticker"]);
    expect(await hooks(page).layerNames()).toEqual(["sticker"]);
    await expect(page.getByTestId("status")).toContainText("Removed bg and its layer");
    // The next file is selected, so Backspace removes that one too.
    await expect(items(page).nth(0)).toHaveClass(/selected/);
    await page.keyboard.press("Backspace");
    await expect(items(page)).toHaveCount(0);
    await expect(page.getByTestId("status")).toHaveAttribute("data-layers", "0");
  });

  test("undo brings back a removed file and its layers, in place, as one step", async ({ page }) => {
    const api = hooks(page);
    // Place the sticker a second time, so two layers come from it.
    await items(page).nth(1).dblclick();
    expect(await api.layerNames()).toEqual(["bg", "sticker", "sticker"]);
    const before = await api.readPixels();
    const depth = await api.undoDepth();
    await items(page).nth(1).click();
    await page.keyboard.press("Delete");
    expect(await api.fileNames()).toEqual(["bg"]);
    expect(await api.layerNames()).toEqual(["bg"]);
    expect(await api.undoDepth()).toBe(depth + 1);
    expect(await api.undoLabel()).toBe("Remove file");

    await page.keyboard.press("Control+z");
    expect(await api.fileNames()).toEqual(["bg", "sticker"]);
    expect(await api.layerNames()).toEqual(["bg", "sticker", "sticker"]);
    expect(await api.readPixels()).toEqual(before);
    // The file's thumbnail still loads (it wasn't revoked), and it can be placed again.
    const thumb = items(page).nth(1).locator("img");
    expect(await thumb.evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth))).toBeGreaterThan(0);

    await page.keyboard.press("Control+y");
    expect(await api.fileNames()).toEqual(["bg"]);
    expect(await api.layerNames()).toEqual(["bg"]);
    await page.keyboard.press("Control+z");
    await items(page).nth(1).dblclick();
    expect(await api.layerNames()).toEqual(["bg", "sticker", "sticker", "sticker"]);
  });

  test("a painted layer goes with the file it was placed from", async ({ page }) => {
    const api = hooks(page);
    await api.selectLayer("sticker");
    await api.replayStroke({ tool: "brush", points: [{ x: 180, y: 150 }, { x: 220, y: 150 }], settings: { size: 6 } });
    expect((await api.layer("sticker"))!.painted).toBe(true);
    await items(page).nth(1).click();
    await page.keyboard.press("Delete");
    expect(await api.layerNames()).toEqual(["bg"]);
    await page.keyboard.press("Control+z");
    expect(await api.layerNames()).toEqual(["bg", "sticker"]);
    expect((await api.layer("sticker"))!.painted).toBe(true);
  });

  test("removing the last layer empties the canvas; the next image dropped becomes the canvas (#70)", async ({ page }) => {
    const api = hooks(page);
    // Remove both files, and with them every layer.
    await items(page).nth(0).click();
    await page.keyboard.press("Delete");
    await page.keyboard.press("Delete");
    await expect(items(page)).toHaveCount(0);
    await expect(page.getByTestId("empty-hint")).toBeVisible();
    // Dropped near a corner, it still becomes the whole canvas, centred.
    await dropFiles(page, "canvas", [await pngFile(page, "tree.png", 35, 55)], { x: 20, y: 20 });
    await expect(page.getByTestId("doc-size")).toHaveText("35 × 55");
    expect((await api.layer("tree"))!.transform).toMatchObject({ x: 17.5, y: 27.5 });
    // Undo goes back through the empty canvas to the old one, size included.
    await page.keyboard.press("Control+z");
    await expect(page.getByTestId("empty-hint")).toBeVisible();
    await page.keyboard.press("Control+z");
    await expect(page.getByTestId("doc-size")).toHaveText("400 × 300");
    expect(await api.layerNames()).toEqual(["sticker"]);
  });

  test("deleting the last layer in the Layers panel empties the canvas too", async ({ page }) => {
    await page.keyboard.press("Delete");
    await page.getByTestId("layer-row").nth(0).click();
    await page.keyboard.press("Delete");
    await expect(page.getByTestId("empty-hint")).toBeVisible();
    // The files stay; placing one makes it the canvas again.
    await items(page).nth(1).dblclick();
    await expect(page.getByTestId("doc-size")).toHaveText("100 × 50");
  });

  test("selecting a layer again makes Delete remove the layer, not the file", async ({ page }) => {
    await items(page).nth(0).click();
    await page.getByTestId("layer-row").nth(0).click();
    await expect(items(page).nth(0)).not.toHaveClass(/selected/);
    await page.keyboard.press("Delete");
    await expect(page.getByTestId("status")).toHaveAttribute("data-layers", "1");
    await expect(items(page)).toHaveCount(2);
  });
});

test.describe("layers panel", () => {
  test.beforeEach(async ({ page }) => setup(page));
  const rows = (page: Page) => page.getByTestId("layer-row");

  test("lists layers topmost first and selects on click", async ({ page }) => {
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).nth(0)).toHaveAttribute("data-name", "sticker");
    await rows(page).nth(1).click();
    expect(await hooks(page).selectedName()).toBe("bg");
    await expect(rows(page).nth(1)).toHaveClass(/selected/);
  });

  test("show/hide changes the canvas and undoes", async ({ page }) => {
    await rows(page).nth(0).getByTestId("toggle-visibility").click();
    expect((await sticker(page))?.visible).toBe(false);
    const px = await hooks(page).readPixels();
    const i = (150 * 400 + 200) * 4;
    expect(px.data.slice(i, i + 3)).not.toEqual([255, 200, 0]);
    await page.keyboard.press("Control+z");
    expect((await sticker(page))?.visible).toBe(true);
  });

  test("text dragged into the rename box is inserted, not blocked", async ({ page }) => {
    await rows(page).nth(0).locator(".layer-name").dblclick();
    const prevented = await page.getByTestId("rename-input").evaluate((el) => {
      const dt = new DataTransfer();
      dt.setData("text/plain", "cool guy");
      const e = new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt });
      el.dispatchEvent(e);
      return e.defaultPrevented;
    });
    expect(prevented).toBe(false);
  });

  test("double-click renames", async ({ page }) => {
    await rows(page).nth(0).locator(".layer-name").dblclick();
    await page.getByTestId("rename-input").fill("cool guy");
    await page.getByTestId("rename-input").press("Enter");
    await expect(rows(page).nth(0)).toHaveAttribute("data-name", "cool guy");
    // Typing in the box must not trigger shortcuts (Delete, letters, Tab).
    await rows(page).nth(0).locator(".layer-name").dblclick();
    await page.getByTestId("rename-input").press("Backspace");
    await page.getByTestId("rename-input").press("Escape");
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).nth(0)).toHaveAttribute("data-name", "cool guy");
  });

  test("Escape cancels a rename, and Enter makes one undo step", async ({ page }) => {
    const depth = await hooks(page).undoDepth();
    await rows(page).nth(0).locator(".layer-name").dblclick();
    await page.getByTestId("rename-input").fill("nope");
    await page.getByTestId("rename-input").press("Escape");
    await expect(rows(page).nth(0)).toHaveAttribute("data-name", "sticker");
    expect(await hooks(page).undoDepth()).toBe(depth);
    await rows(page).nth(0).locator(".layer-name").dblclick();
    await page.getByTestId("rename-input").fill("yes");
    await page.getByTestId("rename-input").press("Enter");
    await expect(rows(page).nth(0)).toHaveAttribute("data-name", "yes");
    expect(await hooks(page).undoDepth()).toBe(depth + 1);
  });

  test("drag to reorder, and Ctrl+[ / Ctrl+]", async ({ page }) => {
    await rows(page).nth(0).dragTo(rows(page).nth(1));
    expect(await hooks(page).layerNames()).toEqual(["sticker", "bg"]);
    await page.keyboard.press("Control+]");
    expect(await hooks(page).layerNames()).toEqual(["bg", "sticker"]);
    await page.keyboard.press("Control+[");
    expect(await hooks(page).layerNames()).toEqual(["sticker", "bg"]);
  });

  test("dragging a layer row selects that layer", async ({ page }) => {
    await rows(page).nth(1).click();
    expect(await hooks(page).selectedName()).toBe("bg");
    await rows(page).nth(0).dragTo(rows(page).nth(1));
    expect(await hooks(page).layerNames()).toEqual(["sticker", "bg"]);
    expect(await hooks(page).selectedName()).toBe("sticker");
  });

  test("duplicate and delete (buttons and keys)", async ({ page }) => {
    await page.getByTestId("duplicate-layer").click();
    expect(await hooks(page).layerNames()).toEqual(["bg", "sticker", "sticker copy"]);
    expect(await hooks(page).selectedName()).toBe("sticker copy");
    await page.keyboard.press("Control+j");
    await expect(rows(page)).toHaveCount(4);
    await page.getByTestId("delete-layer").click();
    await page.keyboard.press("Delete");
    expect(await hooks(page).layerNames()).toEqual(["bg", "sticker"]);
    expect(await hooks(page).selectedName()).toBe("sticker");
  });

  test("opacity slider and blend mode", async ({ page }) => {
    await page.getByTestId("opacity-slider").fill("40");
    await expect(page.getByTestId("opacity-value")).toHaveText("40%");
    expect((await sticker(page))?.opacity).toBeCloseTo(0.4);
    await page.getByTestId("blend-select").selectOption("multiply");
    expect((await sticker(page))?.blendMode).toBe("multiply");
    await expect(rows(page).nth(0).locator(".badge")).toHaveText("multiply");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    expect((await sticker(page))?.opacity).toBe(1);
  });

  test("two separate opacity drags are two undo steps", async ({ page }) => {
    const slider = page.getByTestId("opacity-slider");
    const box = (await slider.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.click(box.x + box.width * 0.5, y);
    await page.mouse.click(box.x + box.width * 0.25, y);
    const after = (await sticker(page))!.opacity;
    expect(after).toBeLessThan(0.4);
    await page.keyboard.press("Control+z");
    expect((await sticker(page))?.opacity).toBeGreaterThan(after);
    expect((await sticker(page))?.opacity).toBeLessThan(1);
  });
});
