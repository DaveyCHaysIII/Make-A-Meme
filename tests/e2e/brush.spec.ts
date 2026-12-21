import { type Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { EMPTY_DOC, insertLayer, resizeCanvas, type ImageLayer } from "../../src/model/document";
import { referenceStroke, type StrokeStyle } from "../../src/render/brush-reference";
import { PaintImage } from "../../src/render/paint-image";
import { maxChannelDiff, premultiply } from "../../src/render/pixels";
import { referenceComposite } from "../../src/render/reference";
import type { Transform } from "../../src/model/transform";
import type { Cutout } from "../../src/model/cutout";
import { SHAPES } from "./helpers/shapes";
import { gradient, hooks, openApp, rings, solid, toPng } from "./helpers/fixtures";
import { dabsFor, loop, toDocLinear, wave, type Pt } from "./helpers/strokes";

const at = (x: number, y: number, scale = 1, rotation = 0): Transform => ({ x, y, scaleX: scale, scaleY: scale, rotation });

test.beforeEach(async ({ page }) => openApp(page));

function maxDiff(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let max = 0;
  for (let i = 0; i < a.length; i++) max = Math.max(max, Math.abs(a[i]! - b[i]!));
  return max;
}

interface StrokeCase {
  name: string;
  transform: Transform;
  points: Pt[];
  size: number;
  hardness: number;
  opacity: number;
}

const CASES: StrokeCase[] = [
  { name: "hard wave", transform: at(40, 30), points: wave(5, 75, 30, 12), size: 9, hardness: 1, opacity: 1 },
  { name: "soft loop at half opacity", transform: at(40, 30), points: loop(35, 30, 14), size: 14, hardness: 0, opacity: 0.5 },
  { name: "scaled and rotated layer", transform: at(40, 30, 1.6, 0.5), points: wave(10, 70, 28, 10), size: 8, hardness: 0.6, opacity: 0.8 },
];

for (const c of CASES) {
  test(`GPU brush matches the CPU reference: ${c.name}`, async ({ page }) => {
    const api = hooks(page);
    await api.newDocument(80, 60);
    const base = gradient(48, 36);
    await api.addRawLayer(base, { name: "photo", transform: c.transform });
    await api.selectLayer("photo");
    await api.replayStroke({ tool: "brush", points: c.points, settings: c, color: "#ff8020" });

    const gpu = (await api.paintPixels("photo"))!;
    const before = premultiply({ width: 48, height: 36, data: Uint8Array.from(base.data) });
    const style: StrokeStyle = {
      radius: c.size / 2,
      hardness: c.hardness,
      opacity: c.opacity,
      paint: [255, 128, 32, 255],
      toDoc: toDocLinear(c.transform, 48, 36),
    };
    const cpu = referenceStroke(
      { width: 48, height: 36, channels: 4, data: Uint8Array.from(before.data) },
      dabsFor(c.points, c.size, c.transform, 48, 36),
      style,
    );
    expect(maxDiff(gpu.data, cpu)).toBeLessThanOrEqual(2);
    // Something was painted at all.
    expect(maxDiff(gpu.data, before.data)).toBeGreaterThan(50);
  });
}

test("eraser hides and Alt-drag restores, matching the CPU reference", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(64, 48);
  await api.addRawLayer(solid(64, 48, [30, 120, 200, 255]), { name: "bg", transform: at(32, 24) });
  await api.addRawLayer(rings(40), { name: "rings", transform: at(32, 24) });
  await api.selectLayer("rings");
  const erase = wave(4, 60, 24, 8);
  await api.replayStroke({ tool: "eraser", points: erase, settings: { size: 10, hardness: 0.5, opacity: 1 } });
  const restore = [
    { x: 32, y: 4 },
    { x: 32, y: 44 },
  ];
  await api.replayStroke({ tool: "eraser", points: restore, alt: true, settings: { size: 6, hardness: 1, opacity: 1 } });

  const mask = (await api.paintPixels("rings", true))!;
  expect(mask.channels).toBe(1);
  const t = at(32, 24);
  const toDoc = toDocLinear(t, 40, 40);
  let ref = PaintImage.neutralMask(40, 40).data;
  ref = referenceStroke({ width: 40, height: 40, channels: 1, data: ref }, dabsFor(erase, 10, t, 40, 40), {
    radius: 5,
    hardness: 0.5,
    opacity: 1,
    paint: [0],
    toDoc,
  });
  ref = referenceStroke({ width: 40, height: 40, channels: 1, data: ref }, dabsFor(restore, 6, t, 40, 40), {
    radius: 3,
    hardness: 1,
    opacity: 1,
    paint: [255],
    toDoc,
  });
  expect(maxDiff(mask.data, ref)).toBeLessThanOrEqual(2);
  expect(Math.min(...mask.data)).toBe(0);
  expect(Math.max(...mask.data)).toBe(255);

  // The composite uses the mask edit the same way as the CPU compositor.
  const rings40 = rings(40);
  const layers: ImageLayer[] = [
    { kind: "image", id: "a", name: "bg", imageId: "bg", width: 64, height: 48, visible: true, opacity: 1, blendMode: "normal", transform: t },
    {
      kind: "image",
      id: "b",
      name: "rings",
      imageId: "rings",
      maskId: "edit",
      width: 40,
      height: 40,
      visible: true,
      opacity: 1,
      blendMode: "normal",
      transform: t,
    },
  ];
  const doc = layers.reduce((d, l) => insertLayer(d, l), resizeCanvas(EMPTY_DOC, 64, 48));
  const images = new Map<string, { width: number; height: number; data: Uint8Array } | PaintImage>([
    ["bg", { width: 64, height: 48, data: Uint8Array.from(solid(64, 48, [30, 120, 200, 255]).data) }],
    ["rings", { width: 40, height: 40, data: Uint8Array.from(rings40.data) }],
    ["edit", new PaintImage(40, 40, 1, Uint8Array.from(mask.data))],
  ]);
  const cpu = referenceComposite(doc, images);
  const gpu = await api.readPixels();
  expect(maxChannelDiff({ ...gpu, data: Uint8Array.from(gpu.data) }, cpu)).toBeLessThanOrEqual(3);
});

test("painting never changes the file or another layer showing the same image", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(40, 40);
  await api.addRawLayer(solid(40, 40, [0, 0, 0, 255]), { name: "a", transform: at(20, 20) });
  const original = await api.readPixels();
  await page.getByTestId("layer-row").first().click();
  await page.keyboard.press("Control+j"); // "a copy", offset by 10 px, selected
  expect(await api.selectedName()).toBe("a copy");
  await api.replayStroke({ tool: "brush", points: [{ x: 25, y: 25 }], settings: { size: 10, hardness: 1, opacity: 1 }, color: "#ffffff" });
  expect((await api.layer("a copy"))!.painted).toBe(true);
  expect((await api.layer("a"))!.painted).toBe(false);
  // Hide the painted copy: what is left is untouched.
  await page.locator('[data-testid="layer-row"][data-name="a copy"]').getByTestId("toggle-visibility").click();
  expect((await api.readPixels()).data).toEqual(original.data);
});

test("the brush with no layer selected adds a Paint layer; undo removes it", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(50, 40);
  await api.addRawLayer(solid(50, 40, [10, 10, 10, 255]), { name: "bg", transform: at(25, 20) });
  expect(await api.selectedName()).toBeNull();

  await api.replayStroke({ tool: "brush", points: wave(5, 45, 20, 5), settings: { size: 6 } });
  expect(await api.layerNames()).toEqual(["bg", "Paint"]);
  expect(await api.selectedName()).toBe("Paint");
  const paint = (await api.paintPixels("Paint"))!;
  expect([paint.width, paint.height]).toEqual([50, 40]);
  await page.keyboard.press("Control+z");
  expect(await api.layerNames()).toEqual(["bg"]);
  await page.keyboard.press("Control+y");
  expect(await api.layerNames()).toEqual(["bg", "Paint"]);
});

test("each stroke is one undo step that restores the pixels exactly", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(40, 30);
  await api.addRawLayer(gradient(40, 30), { name: "g", transform: at(20, 15) });
  const before = await api.readPixels();
  await api.replayStroke({ tool: "brush", points: wave(2, 38, 15, 6), settings: { size: 5, hardness: 1, opacity: 1 }, color: "#00ff00" });
  const first = await api.readPixels();
  await api.replayStroke({ tool: "brush", points: loop(20, 15, 8), settings: { size: 4 }, color: "#0000ff" });
  const second = await api.readPixels();
  expect(await api.undoLabel()).toBe("Brush stroke");

  await page.keyboard.press("Control+z");
  expect((await api.readPixels()).data).toEqual(first.data);
  await page.keyboard.press("Control+z");
  expect((await api.readPixels()).data).toEqual(before.data);
  await page.keyboard.press("Control+y");
  await page.keyboard.press("Control+y");
  expect((await api.readPixels()).data).toEqual(second.data);
});

test("eyedropper and Alt-click pick the brush colour from the canvas", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(40, 40);
  await api.addRawLayer(solid(20, 40, [200, 40, 10, 255]), { transform: at(10, 20) });
  await api.addRawLayer(solid(20, 40, [5, 90, 250, 255]), { transform: at(30, 20) });
  await api.render();
  const canvas = page.getByTestId("canvas");
  const point = async (x: number, y: number) => {
    const box = (await canvas.boundingBox())!;
    const v = await api.view();
    return [box.x + v.offsetX + x * v.zoom, box.y + v.offsetY + y * v.zoom] as const;
  };

  await page.keyboard.press("i");
  await expect(page.getByTestId("tool-eyedropper")).toHaveAttribute("aria-pressed", "true");
  await page.mouse.click(...(await point(10, 20)));
  expect(await api.brushColor()).toBe("#c8280a");

  await page.keyboard.press("b");
  await page.keyboard.down("Alt");
  await page.mouse.click(...(await point(30, 20)));
  await page.keyboard.up("Alt");
  expect(await api.brushColor()).toBe("#055afa");
  await expect(page.getByTestId("brush-color")).toHaveValue("#055afa");
  // Picking is not an edit.
  expect(await api.undoLabel()).toBe("Add layer");
});

test("painting with the mouse: B, a drag, the outline and [ ]", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(200, 150);
  await api.addRawLayer(solid(200, 150, [0, 0, 0, 255]), { name: "bg", transform: at(100, 75) });
  await api.render();
  await page.keyboard.press("b");
  await expect(page.getByTestId("tool-brush")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("brush-size-value")).toHaveText("30px");
  await page.keyboard.press("]");
  await expect(page.getByTestId("brush-size-value")).toHaveText("35px");
  await page.keyboard.press("[");
  await page.keyboard.press("[");
  await expect(page.getByTestId("brush-size-value")).toHaveText("25px");

  const canvas = page.getByTestId("canvas");
  const box = (await canvas.boundingBox())!;
  const v = await api.view();
  const sx = (x: number) => box.x + v.offsetX + x * v.zoom;
  const sy = (y: number) => box.y + v.offsetY + y * v.zoom;
  await page.mouse.move(sx(40), sy(75));
  await expect(page.getByTestId("brush-outline")).toHaveAttribute("r", String((25 / 2) * v.zoom));
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(sx(40 + i * 12), sy(75));
  await page.mouse.up();
  expect(await api.undoLabel()).toBe("Brush stroke");
  const px = await api.readPixels();
  const o = (75 * 200 + 100) * 4;
  expect(px.data.slice(o, o + 4)).toEqual([255, 255, 255, 255]);
  const above = (20 * 200 + 100) * 4;
  expect(px.data.slice(above, above + 4)).toEqual([0, 0, 0, 255]);
});

test("Escape drops a stroke in progress", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(100, 100);
  await api.addRawLayer(solid(100, 100, [0, 0, 0, 255]), { transform: at(50, 50) });
  await api.render();
  const before = await api.readPixels();
  const depth = await api.undoDepth();
  await page.keyboard.press("b");
  const box = (await page.getByTestId("canvas").boundingBox())!;
  const v = await api.view();
  await page.mouse.move(box.x + v.offsetX + 20 * v.zoom, box.y + v.offsetY + 50 * v.zoom);
  await page.mouse.down();
  await page.mouse.move(box.x + v.offsetX + 80 * v.zoom, box.y + v.offsetY + 50 * v.zoom, { steps: 5 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await api.undoDepth()).toBe(depth);
  expect((await api.readPixels()).data).toEqual(before.data);
});

async function goldenDoc(page: Page, cutout?: Cutout) {
  const api = hooks(page);
  await api.newDocument(120, 80);
  await api.addRawLayer(gradient(120, 80), { name: "bg", transform: at(60, 40) });
  await api.addRawLayer(rings(64), { name: "rings", transform: at(60, 40, 1.1, 0.2), ...(cutout ? { cutout } : {}) });
  await api.selectLayer("rings");
  return api;
}

test("golden: recorded brush strokes", async ({ page }) => {
  const api = await goldenDoc(page);
  await api.replayStroke({ tool: "brush", points: wave(8, 112, 20, 10), settings: { size: 10, hardness: 1, opacity: 1 }, color: "#ffffff" });
  await api.replayStroke({ tool: "brush", points: loop(50, 50, 18), settings: { size: 16, hardness: 0, opacity: 0.6 }, color: "#e02060" });
  expect(await toPng(page, await api.readPixels())).toMatchSnapshot("brush-strokes.png");
});

test("golden: recorded eraser strokes on a cut-out layer", async ({ page }) => {
  // The restore stroke crosses the cut-out's hole, showing that part again.
  const api = await goldenDoc(page, SHAPES.hole);
  await api.replayStroke({ tool: "eraser", points: wave(20, 100, 40, 14), settings: { size: 12, hardness: 0.3, opacity: 1 } });
  await api.replayStroke({ tool: "eraser", points: [{ x: 60, y: 10 }, { x: 60, y: 70 }], alt: true, settings: { size: 8 } });
  expect(await toPng(page, await api.readPixels())).toMatchSnapshot("eraser-strokes.png");
});

test("the Move tool clicks through erased pixels to the layer below", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(100, 100);
  await api.addRawLayer(solid(100, 100, [0, 0, 0, 255]), { name: "bottom", transform: at(50, 50) });
  await api.addRawLayer(solid(100, 100, [255, 255, 255, 255]), { name: "top", transform: at(50, 50) });
  await api.selectLayer("top");
  await api.replayStroke({ tool: "eraser", points: [{ x: 50, y: 50 }], settings: { size: 30, hardness: 1, opacity: 1 } });
  await api.render();
  await page.keyboard.press("v");
  const box = (await page.getByTestId("canvas").boundingBox())!;
  const v = await api.view();
  const click = (x: number, y: number) => page.mouse.click(box.x + v.offsetX + x * v.zoom, box.y + v.offsetY + y * v.zoom);
  await click(50, 50);
  expect(await api.selectedName()).toBe("bottom");
  await click(10, 10);
  expect(await api.selectedName()).toBe("top");
});

test("undo still restores a stroke after its pixels came back from the GPU", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(600, 300); // more than one 256 px tile
  await api.addRawLayer(gradient(600, 300), { name: "g", transform: at(300, 150) });
  await api.selectLayer("g");
  const before = await api.readPixels();
  await api.replayStroke({ tool: "brush", points: wave(10, 590, 150, 100), settings: { size: 20 }, color: "#123456" });
  const painted = await api.readPixels();
  // A second stroke on top, then let the idle read-back run.
  await api.replayStroke({ tool: "brush", points: wave(10, 590, 100, 50), settings: { size: 12 }, color: "#abcdef" });
  await page.waitForTimeout(300);
  await page.keyboard.press("Control+z");
  expect((await api.readPixels()).data).toEqual(painted.data);
  await page.keyboard.press("Control+z");
  expect((await api.readPixels()).data).toEqual(before.data);
});

test("a graphics reset in the middle of a stroke drops the stroke without errors; painted pixels survive", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const api = hooks(page);
  await api.newDocument(100, 100);
  await api.addRawLayer(solid(100, 100, [0, 0, 0, 255]), { name: "bg", transform: at(50, 50) });
  await api.selectLayer("bg");
  // An earlier stroke, already read back to the CPU copy, must survive the reset.
  await api.replayStroke({ tool: "brush", points: [{ x: 20, y: 20 }], settings: { size: 10, hardness: 1 }, color: "#ffffff" });
  await api.paintPixels("bg");
  await api.render();
  const depth = await api.undoDepth();
  await page.keyboard.press("b");
  const box = (await page.getByTestId("canvas").boundingBox())!;
  const v = await api.view();
  const at2 = (x: number, y: number) => [box.x + v.offsetX + x * v.zoom, box.y + v.offsetY + y * v.zoom] as const;
  await page.mouse.move(...at2(50, 80));
  await page.mouse.down();
  await page.mouse.move(...at2(70, 80));
  const restored = page.evaluate(() => {
    const gl = document.querySelector("canvas")!.getContext("webgl2")!;
    const ext = gl.getExtension("WEBGL_lose_context")!;
    ext.loseContext();
    return new Promise<void>((r) => {
      gl.canvas.addEventListener("webglcontextrestored", () => r(), { once: true });
      setTimeout(() => ext.restoreContext(), 50);
    });
  });
  await page.mouse.move(...at2(90, 80));
  await page.mouse.up();
  await restored;
  expect(errors).toEqual([]);
  expect(await api.undoDepth()).toBe(depth);
  const px = await api.readPixels();
  expect(px.data.slice((20 * 100 + 20) * 4, (20 * 100 + 20) * 4 + 4)).toEqual([255, 255, 255, 255]);
  expect(px.data.slice((80 * 100 + 70) * 4, (80 * 100 + 70) * 4 + 4)).toEqual([0, 0, 0, 255]);
});
