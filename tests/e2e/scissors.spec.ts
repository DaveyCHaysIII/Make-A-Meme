import { type Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { hooks, openApp, openWithDialog, pngFile, solid } from "./helpers/fixtures";

type Pt = { x: number; y: number };

/** Page coordinates of a document point, using the current view. */
async function pagePoint(page: Page, x: number, y: number): Promise<Pt> {
  const box = (await page.getByTestId("canvas").boundingBox())!;
  const v = await hooks(page).view();
  return { x: box.x + v.offsetX + x * v.zoom, y: box.y + v.offsetY + y * v.zoom };
}

async function clickDoc(page: Page, x: number, y: number, modifiers: ("Shift" | "Alt")[] = []) {
  const p = await pagePoint(page, x, y);
  for (const m of modifiers) await page.keyboard.down(m);
  await page.mouse.click(p.x, p.y);
  for (const m of modifiers) await page.keyboard.up(m);
}

/** Clicks the points of a polygon (document coords), then its first point to close it. */
async function cutPolygon(page: Page, pts: [number, number][], modifiers: ("Shift" | "Alt")[] = []) {
  for (const [i, [x, y]] of pts.entries()) await clickDoc(page, x, y, i === 0 ? modifiers : []);
  await clickDoc(page, pts[0]![0], pts[0]![1]);
}

/** Holds the button and draws through the points. */
async function freehand(page: Page, pts: [number, number][]) {
  const first = await pagePoint(page, ...pts[0]!);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (const [x, y] of pts.slice(1)) {
    const p = await pagePoint(page, x, y);
    await page.mouse.move(p.x, p.y, { steps: 4 });
  }
  await page.mouse.up();
}

async function alphaAt(page: Page, x: number, y: number, preview = false): Promise<number> {
  const px = await hooks(page).readPixels(preview);
  return px.data[(y * px.width + x) * 4 + 3]!;
}

const photo = (page: Page) => hooks(page).layer("photo");
const RECT: [number, number][] = [
  [100, 80],
  [300, 80],
  [300, 220],
  [100, 220],
];

/** One 400×300 opaque layer filling the canvas, at 100%, with the Scissors tool. */
async function setup(page: Page) {
  await openApp(page);
  await openWithDialog(page, [await pngFile(page, "photo.png", 400, 300)]);
  await page.getByTestId("zoom-100").click();
  await page.keyboard.press("s");
  await expect(page.getByTestId("tool-scissors")).toHaveAttribute("aria-pressed", "true");
}

test.describe("scissors: drawing a shape", () => {
  test.beforeEach(async ({ page }) => setup(page));

  test("click points, then click the first point: the outside is hidden, as one undo step", async ({ page }) => {
    const depth = await hooks(page).undoDepth();
    for (const [x, y] of RECT) await clickDoc(page, x, y);
    await expect(page.getByTestId("draft")).toHaveAttribute("data-points", "4");
    // The first point lights up when the cursor is close enough to close the shape.
    const first = await pagePoint(page, 103, 82);
    await page.mouse.move(first.x, first.y);
    await expect(page.getByTestId("draft-first")).toHaveAttribute("data-near", "true");
    await page.mouse.click(first.x, first.y);

    await expect(page.getByTestId("draft")).toHaveCount(0);
    const cut = (await photo(page))!.cutout!;
    expect(cut.regions).toHaveLength(1);
    expect(cut.regions[0]!.points).toHaveLength(4);
    expect(await alphaAt(page, 200, 150)).toBe(255);
    expect(await alphaAt(page, 50, 50)).toBe(0);
    expect(await alphaAt(page, 350, 250)).toBe(0);
    expect(await hooks(page).undoDepth()).toBe(depth + 1);
    await expect(page.getByTestId("cutout-badge")).toBeVisible();
    await expect(page.getByTestId("cut-point")).toHaveCount(4);

    await page.keyboard.press("Control+z");
    expect((await photo(page))!.cutout).toBeUndefined();
    expect(await alphaAt(page, 50, 50)).toBe(255);
  });

  test("Enter closes the shape; so does a double-click", async ({ page }) => {
    for (const [x, y] of RECT.slice(0, 3)) await clickDoc(page, x, y);
    await page.keyboard.press("Enter");
    expect((await photo(page))!.cutout!.regions[0]!.points).toHaveLength(3);

    await clickDoc(page, 20, 20);
    await clickDoc(page, 380, 20);
    const p = await pagePoint(page, 200, 280);
    await page.mouse.dblclick(p.x, p.y);
    const pts = (await photo(page))!.cutout!.regions[0]!.points;
    expect(pts).toHaveLength(3);
    expect(pts[2]!.y).toBeCloseTo(280, 0);
  });

  test("Backspace removes the last point and Escape cancels; neither deletes the layer", async ({ page }) => {
    for (const [x, y] of RECT) await clickDoc(page, x, y);
    await page.keyboard.press("Backspace");
    await expect(page.getByTestId("draft")).toHaveAttribute("data-points", "3");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("draft")).toHaveCount(0);
    expect((await photo(page))!.cutout).toBeUndefined();
    expect(await hooks(page).layerNames()).toEqual(["photo"]);
  });

  test("Ctrl+Y while drawing keeps the shape when there is nothing to redo", async ({ page }) => {
    for (const [x, y] of RECT.slice(0, 3)) await clickDoc(page, x, y);
    await page.keyboard.press("Control+y");
    await expect(page.getByTestId("draft")).toHaveAttribute("data-points", "3");
  });

  test("Ctrl+Z while drawing drops the shape, not an earlier edit", async ({ page }) => {
    await cutPolygon(page, RECT);
    await clickDoc(page, 20, 20);
    await clickDoc(page, 60, 20);
    await page.keyboard.press("Control+z");
    await expect(page.getByTestId("draft")).toHaveCount(0);
    expect((await photo(page))!.cutout).toBeDefined();
  });

  test("hold and drag draws freehand; a lasso that ends at its start closes itself", async ({ page }) => {
    const circle: [number, number][] = Array.from({ length: 33 }, (_, i) => {
      const a = (i / 32) * Math.PI * 2;
      return [200 + 90 * Math.cos(a), 150 + 90 * Math.sin(a)];
    });
    await freehand(page, circle);
    const pts = (await photo(page))!.cutout!.regions[0]!.points;
    // Simplified: far fewer points than were recorded, but enough to stay round.
    expect(pts.length).toBeGreaterThan(12);
    expect(pts.length).toBeLessThan(100);
    expect(await alphaAt(page, 200, 150)).toBe(255);
    expect(await alphaAt(page, 200 + 80, 150)).toBe(255);
    expect(await alphaAt(page, 200 + 64, 150 + 64)).toBe(0);
  });

  test("clicks and freehand mix in one shape", async ({ page }) => {
    await clickDoc(page, 100, 80);
    await clickDoc(page, 300, 80);
    await freehand(page, [
      [300, 120],
      [320, 160],
      [300, 220],
    ]);
    await clickDoc(page, 100, 220);
    await page.keyboard.press("Enter");
    expect(await alphaAt(page, 310, 160)).toBe(255);
    expect(await alphaAt(page, 200, 150)).toBe(255);
    expect(await alphaAt(page, 50, 150)).toBe(0);
  });

  test("Shift adds a region, Alt cuts a hole, a plain shape replaces", async ({ page }) => {
    await cutPolygon(page, RECT);
    await cutPolygon(
      page,
      [
        [320, 20],
        [380, 20],
        [380, 80],
      ],
      ["Shift"],
    );
    await cutPolygon(
      page,
      [
        [180, 130],
        [220, 130],
        [220, 170],
        [180, 170],
      ],
      ["Alt"],
    );
    const cut = (await photo(page))!.cutout!;
    expect(cut.regions.map((r) => r.mode)).toEqual(["add", "add", "subtract"]);
    expect(await alphaAt(page, 365, 30)).toBe(255);
    expect(await alphaAt(page, 200, 150)).toBe(0);
    expect(await alphaAt(page, 120, 100)).toBe(255);

    // Away from the existing points and edges, a plain shape starts over.
    await cutPolygon(page, [
      [20, 240],
      [80, 240],
      [80, 290],
    ]);
    expect((await photo(page))!.cutout!.regions).toHaveLength(1);
    expect(await alphaAt(page, 120, 100)).toBe(0);
  });

  test("with no layer selected, the first click selects the layer under the cursor", async ({ page }) => {
    await clickDoc(page, 200, 150); // starts a shape on the selected layer
    await page.keyboard.press("Escape");
    await page.keyboard.press("v");
    await clickDoc(page, -50, -50); // the Move tool deselects
    expect(await hooks(page).selectedName()).toBeNull();
    await page.keyboard.press("s");
    await clickDoc(page, 200, 150);
    expect(await hooks(page).selectedName()).toBe("photo");
    await expect(page.getByTestId("draft")).toHaveAttribute("data-points", "1");
  });
});

test.describe("scissors: editing a cut-out", () => {
  test.beforeEach(async ({ page }) => {
    await setup(page);
    await cutPolygon(page, RECT);
  });

  test("drag a point to move it: live, then one undo step", async ({ page }) => {
    const depth = await hooks(page).undoDepth();
    const from = await pagePoint(page, 300, 220);
    const to = await pagePoint(page, 360, 280);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
    expect(await alphaAt(page, 320, 235, true)).toBe(255); // already showing during the drag
    expect(await alphaAt(page, 320, 235)).toBe(0); // but not committed yet
    await page.mouse.up();
    const pts = (await photo(page))!.cutout!.regions[0]!.points;
    expect(pts[2]).toEqual({ x: 360, y: 280 });
    expect(await hooks(page).undoDepth()).toBe(depth + 1);
  });

  test("Ctrl+Z during a point drag waits: earlier edits are kept", async ({ page }) => {
    await page.getByTestId("invert-cutout").check();
    await page.getByTestId("invert-cutout").uncheck();
    const depth = await hooks(page).undoDepth();
    const from = await pagePoint(page, 300, 220);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 30, from.y + 30, { steps: 3 });
    await page.keyboard.press("Control+z");
    await page.mouse.up();
    expect(await hooks(page).undoDepth()).toBe(depth + 1);
    expect((await photo(page))!.cutout!.regions[0]!.points[2]).toEqual({ x: 330, y: 250 });
    await page.keyboard.press("Control+z");
    expect((await photo(page))!.cutout!.regions[0]!.points[2]).toEqual({ x: 300, y: 220 });
  });

  test("Escape during a point drag puts it back", async ({ page }) => {
    const from = await pagePoint(page, 300, 220);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, from.y + 40, { steps: 3 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    expect((await photo(page))!.cutout!.regions[0]!.points[2]).toEqual({ x: 300, y: 220 });
  });

  test("press an edge to add a point there, and drag it", async ({ page }) => {
    const from = await pagePoint(page, 200, 80);
    const to = await pagePoint(page, 200, 30);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    const pts = (await photo(page))!.cutout!.regions[0]!.points;
    expect(pts).toHaveLength(5);
    expect(pts[1]).toEqual({ x: 200, y: 30 });
    expect(await alphaAt(page, 200, 50)).toBe(255);
  });

  test("Feather softens the edge; each slider drag is one undo step", async ({ page }) => {
    const depth = await hooks(page).undoDepth();
    await page.getByTestId("feather-slider").fill("20");
    await expect(page.getByTestId("feather-value")).toHaveText("20px");
    expect((await photo(page))!.cutout!.feather).toBe(20);
    const edge = await alphaAt(page, 100, 150);
    expect(edge).toBeGreaterThan(80);
    expect(edge).toBeLessThan(175);
    expect(await alphaAt(page, 200, 150)).toBe(255);
    expect(await hooks(page).undoDepth()).toBe(depth + 1);
    await page.keyboard.press("Control+z");
    expect((await photo(page))!.cutout!.feather).toBe(0);
  });

  test("Invert keeps the outside", async ({ page }) => {
    await page.getByTestId("invert-cutout").check();
    expect(await alphaAt(page, 200, 150)).toBe(0);
    expect(await alphaAt(page, 50, 50)).toBe(255);
    await page.keyboard.press("Control+z");
    expect(await alphaAt(page, 200, 150)).toBe(255);
  });

  test("Remove cut-out shows the whole image again", async ({ page }) => {
    await page.getByTestId("remove-cutout").click();
    expect((await photo(page))!.cutout).toBeUndefined();
    expect(await alphaAt(page, 50, 50)).toBe(255);
    await expect(page.getByTestId("cutout-badge")).toHaveCount(0);
    await expect(page.getByTestId("remove-cutout")).toBeDisabled();
  });

  test("Crop to cut-out trims the layer without moving anything on the canvas", async ({ page }) => {
    const before = await hooks(page).readPixels();
    await page.getByTestId("crop-cutout").click();
    await expect.poll(async () => (await photo(page))!.width).toBe(200);
    const layer = (await photo(page))!;
    expect(layer.height).toBe(140);
    expect(layer.transform).toMatchObject({ x: 200, y: 150 });
    expect(layer.cutout!.regions[0]!.points[0]).toEqual({ x: 0, y: 0 });
    const after = await hooks(page).readPixels();
    let diff = 0;
    for (let i = 0; i < after.data.length; i++) diff = Math.max(diff, Math.abs(after.data[i]! - before.data[i]!));
    expect(diff).toBeLessThanOrEqual(1);
    await page.keyboard.press("Control+z");
    expect((await photo(page))!.width).toBe(400);
  });

  test("the cut-out moves with its layer, and the Move tool ignores hidden parts", async ({ page }) => {
    await page.keyboard.press("v");
    // Pressing a hidden part selects nothing (and so drags nothing).
    await clickDoc(page, 50, 50);
    expect(await hooks(page).selectedName()).toBeNull();
    const from = await pagePoint(page, 200, 150);
    const to = await pagePoint(page, 230, 150);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    expect(await alphaAt(page, 320, 150)).toBe(255);
    expect(await alphaAt(page, 110, 150)).toBe(0);
  });
});

test("a cut-out layer over another shows the layer below through the hidden part", async ({ page }) => {
  await openApp(page);
  await openWithDialog(page, [
    await pngFile(page, "bg.png", 400, 300, solid(400, 300, [0, 0, 255, 255])),
    await pngFile(page, "photo.png", 400, 300, solid(400, 300, [255, 0, 0, 255])),
  ]);
  await page.getByTestId("file-item").nth(1).dblclick();
  await page.getByTestId("zoom-100").click();
  await page.keyboard.press("s");
  await cutPolygon(page, RECT);
  const px = await hooks(page).readPixels();
  const rgb = (x: number, y: number) => Array.from(px.data.slice((y * 400 + x) * 4, (y * 400 + x) * 4 + 3));
  expect(rgb(200, 150)).toEqual([255, 0, 0]);
  expect(rgb(50, 50)).toEqual([0, 0, 255]);
});

test.describe("scissors: the hidden part shows faintly while editing", () => {
  const RED_OVER_BLUE: number[] = [77, 0, 179];

  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await openWithDialog(page, [
      await pngFile(page, "bg.png", 400, 300, solid(400, 300, [0, 0, 255, 255])),
      await pngFile(page, "photo.png", 400, 300, solid(400, 300, [255, 0, 0, 255])),
    ]);
    await page.getByTestId("file-item").nth(1).dblclick();
    await page.getByTestId("zoom-100").click();
    await page.keyboard.press("s");
    await cutPolygon(page, RECT);
  });

  async function viewRgb(page: Page, x: number, y: number) {
    const px = await hooks(page).readViewPixels();
    return Array.from(px.data.slice((y * px.width + x) * 4, (y * px.width + x) * 4 + 3));
  }

  test("with Scissors, the outside of the cut-out shows at low opacity on screen only", async ({ page }) => {
    // On screen: 30% of the hidden red over the blue background; the kept part is untouched.
    const ghost = await viewRgb(page, 50, 50);
    for (const [i, c] of RED_OVER_BLUE.entries()) expect(Math.abs(ghost[i]! - c)).toBeLessThanOrEqual(1);
    expect(await viewRgb(page, 200, 150)).toEqual([255, 0, 0]);
    // The image itself (what export and copy use) still hides it.
    const px = await hooks(page).readPixels(true);
    expect(Array.from(px.data.slice((50 * 400 + 50) * 4, (50 * 400 + 50) * 4 + 3))).toEqual([0, 0, 255]);
  });

  test("reading the image (as export will) doesn't drop the ghost from the screen", async ({ page }) => {
    await hooks(page).render();
    const before = await page.getByTestId("canvas").screenshot();
    await hooks(page).readPixels(); // composites without the ghost
    await hooks(page).render(); // same document: must not reuse that result
    expect(await page.getByTestId("canvas").screenshot()).toEqual(before);
  });

  test("switching to Move hides it again; back to Scissors shows it", async ({ page }) => {
    await page.keyboard.press("v");
    expect(await viewRgb(page, 50, 50)).toEqual([0, 0, 255]);
    await page.keyboard.press("s");
    const ghost = await viewRgb(page, 50, 50);
    expect(Math.abs(ghost[0]! - RED_OVER_BLUE[0]!)).toBeLessThanOrEqual(1);
  });

  test("it follows the selected layer: selecting the background hides it", async ({ page }) => {
    await page.getByTestId("layer-row").nth(1).click();
    expect(await hooks(page).selectedName()).toBe("bg");
    expect(await viewRgb(page, 50, 50)).toEqual([0, 0, 255]);
  });

  test("a Shift shape drawn in the ghosted area is kept", async ({ page }) => {
    await cutPolygon(
      page,
      [
        [20, 20],
        [80, 20],
        [80, 80],
      ],
      ["Shift"],
    );
    expect(await viewRgb(page, 70, 30)).toEqual([255, 0, 0]);
    const px = await hooks(page).readPixels();
    expect(Array.from(px.data.slice((30 * 400 + 70) * 4, (30 * 400 + 70) * 4 + 3))).toEqual([255, 0, 0]);
  });
});

test.describe("scissors with touch", () => {
  test.use({ hasTouch: true });

  test("tapping the first point closes the shape (no hover needed)", async ({ page }) => {
    await setup(page);
    const tap = async (x: number, y: number) => {
      const p = await pagePoint(page, x, y);
      await page.touchscreen.tap(p.x, p.y);
    };
    for (const [x, y] of RECT) await tap(x, y);
    await expect(page.getByTestId("draft")).toHaveAttribute("data-points", "4");
    await tap(100, 80);
    await expect(page.getByTestId("draft")).toHaveCount(0);
    expect((await photo(page))!.cutout!.regions[0]!.points).toHaveLength(4);
  });
});
