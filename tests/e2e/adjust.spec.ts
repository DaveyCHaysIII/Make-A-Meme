import { type Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { NEUTRAL_ADJUSTMENTS, NO_FILTERS, type Adjustments, type Filters } from "../../src/model/adjust";
import { EMPTY_DOC, insertLayer, resizeCanvas, type Doc, type ImageLayer } from "../../src/model/document";
import { maxChannelDiff, type RgbaImage } from "../../src/render/pixels";
import { referenceComposite } from "../../src/render/reference";
import { gradient, hooks, openApp, openWithDialog, pngFile, rings, solid, toPng, type RawImage } from "./helpers/fixtures";

const at = (x: number, y: number, scale = 1, rotation = 0) => ({ x, y, scaleX: scale, scaleY: scale, rotation });
const adj = (a: Partial<Adjustments>): Adjustments => ({ ...NEUTRAL_ADJUSTMENTS, ...a });
const fil = (f: Partial<Filters>): Filters => ({ ...NO_FILTERS, ...f });

interface FixtureLayer {
  image: RawImage;
  props: Pick<ImageLayer, "transform"> & Partial<Pick<ImageLayer, "name" | "opacity" | "adjust" | "filters">>;
}

/** The same document in the page (GPU) and in Node (CPU reference). */
async function renderBoth(page: Page, w: number, h: number, layers: FixtureLayer[]) {
  const api = hooks(page);
  await api.newDocument(w, h);
  let doc: Doc = resizeCanvas(EMPTY_DOC, w, h);
  const images = new Map<string, RgbaImage>();
  const jpegs = new Map<string, RgbaImage>();
  for (const [i, l] of layers.entries()) {
    const name = l.props.name ?? `L${i}`;
    await api.addRawLayer(l.image, { ...l.props, name });
    images.set(name, { width: l.image.width, height: l.image.height, data: Uint8Array.from(l.image.data) });
    doc = insertLayer(doc, {
      kind: "image",
      id: name,
      name,
      imageId: name,
      width: l.image.width,
      height: l.image.height,
      visible: true,
      opacity: l.props.opacity ?? 1,
      blendMode: "normal",
      transform: l.props.transform,
      ...(l.props.adjust ? { adjust: l.props.adjust } : {}),
      ...(l.props.filters ? { filters: l.props.filters } : {}),
    });
  }
  if (layers.some((l) => (l.props.filters?.jpeg ?? 0) > 0)) {
    await api.jpegSettled();
    for (const l of doc.layers) {
      const j = await api.jpegPixels(l.name);
      if (j) jpegs.set(l.name, { width: j.width, height: j.height, data: Uint8Array.from(j.data) });
    }
  }
  const gpu = await api.readPixels();
  const cpu = referenceComposite(doc, images, {}, (layer) => jpegs.get(layer.name));
  return { gpu: { ...gpu, data: Uint8Array.from(gpu.data) }, cpu, jpegs };
}

const diff = (a: RawImage, b: RawImage) =>
  maxChannelDiff({ ...a, data: Uint8Array.from(a.data) }, { ...b, data: Uint8Array.from(b.data) });

/** Pixels where any channel differs by more than `tolerance`. */
function countOver(a: RgbaImage, b: RgbaImage, tolerance: number): number {
  let over = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    let d = 0;
    for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(a.data[i + c]! - b.data[i + c]!));
    if (d > tolerance) over++;
  }
  return over;
}

test.beforeEach(async ({ page }) => openApp(page));

const CASES: [string, Adjustments][] = [
  ["brightness", adj({ brightness: 0.25 })],
  ["darker", adj({ brightness: -0.3 })],
  ["contrast", adj({ contrast: 0.5 })],
  ["flatter", adj({ contrast: -0.6 })],
  ["saturation", adj({ saturation: 1.8 })],
  ["desaturated", adj({ saturation: 0.3 })],
  ["hue", adj({ hue: 120 })],
  ["black & white", adj({ bw: true })],
  ["all together", adj({ brightness: 0.1, contrast: 0.3, saturation: 1.4, hue: -60 })],
];

for (const [name, a] of CASES) {
  test(`GPU matches CPU reference: ${name}`, async ({ page }) => {
    const { gpu, cpu } = await renderBoth(page, 48, 32, [
      { image: gradient(48, 32), props: { transform: at(24, 16), adjust: a } },
      { image: rings(24), props: { transform: at(30, 14, 1.2, 0.3), adjust: a, opacity: 0.8 } },
    ]);
    // Translucent pixels are unpremultiplied from 8 bits, so allow a little more than plain layers.
    expect(countOver(gpu, cpu, 2)).toBeLessThanOrEqual(3);
    expect(maxChannelDiff(gpu, cpu)).toBeLessThanOrEqual(8);
  });
}

test("adjustments never change the layer's pixels, and neutral ones change nothing", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(48, 32);
  await api.addRawLayer(gradient(48, 32), { transform: at(24, 16), name: "a" });
  const plain = await api.readPixels();
  await api.addRawLayer(gradient(48, 32), { transform: at(24, 16), name: "b", adjust: NEUTRAL_ADJUSTMENTS, filters: NO_FILTERS });
  expect(await api.readPixels()).toEqual(plain);
});

test("GPU matches CPU reference: deep-fry and posterize", async ({ page }) => {
  const { gpu, cpu } = await renderBoth(page, 64, 48, [
    { image: gradient(64, 48), props: { transform: at(32, 24), filters: fil({ deepFry: 0.7 }) } },
    { image: rings(32), props: { transform: at(20, 20), filters: fil({ posterize: 4 }) } },
    { image: rings(32), props: { transform: at(44, 28, 1.1, 0.2), adjust: adj({ hue: 40 }), filters: fil({ deepFry: 1, posterize: 6 }) } },
  ]);
  // Posterize rounds, so a value right on a level boundary can land on either side.
  expect(countOver(gpu, cpu, 3)).toBeLessThan((gpu.data.length / 4) * 0.01);
});

test("JPEG-ify: crusty colour, same alpha, matches the reference given the same JPEG", async ({ page }) => {
  const image = rings(48);
  const { gpu, cpu, jpegs } = await renderBoth(page, 48, 48, [
    { image, props: { transform: at(24, 24), filters: fil({ jpeg: 0.8 }), name: "j" } },
  ]);
  expect(jpegs.get("j")).toBeDefined();
  const api = hooks(page);
  // Chromium (and so WebView2 on Windows) encodes in the worker, off the main thread.
  expect(await api.jpegInWorker()).toBe(true);
  await api.newDocument(48, 48);
  await api.addRawLayer(image, { transform: at(24, 24) });
  const plain = await api.readPixels();
  let changed = 0;
  for (let i = 0; i < gpu.data.length; i += 4) {
    // Alpha is the layer's own.
    expect(gpu.data[i + 3]).toBe(plain.data[i + 3]);
    if (Math.abs(gpu.data[i]! - plain.data[i]!) > 6) changed++;
  }
  expect(changed).toBeGreaterThan(20);
  expect(countOver(gpu, cpu, 3)).toBeLessThanOrEqual(4);
});

/** Red on top, blue below: shows whether a read-back came out upside down. */
function topRedBottomBlue(w: number, h: number): RawImage {
  const data: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.push(...(y < h / 2 ? [230, 20, 20, 255] : [20, 20, 230, 255]));
  return { width: w, height: h, data };
}

const pixel = (img: RawImage, x: number, y: number) => img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4);

test("JPEG-ify keeps the picture the right way up for imported and painted layers", async ({ page }) => {
  const api = hooks(page);
  // An imported file is an ImageBitmap: read back from its texture.
  await openWithDialog(page, [await pngFile(page, "flag.png", 64, 48, topRedBottomBlue(64, 48))]);
  await expect.poll(() => api.layerNames()).toEqual(["flag"]);
  await api.selectLayer("flag");
  await page.getByTestId("jpeg-slider").fill("60");
  await api.jpegSettled();
  for (const img of [(await api.jpegPixels("flag"))!, await api.readPixels()]) {
    expect(pixel(img, 32, 8)[0]).toBeGreaterThan(150);
    expect(pixel(img, 32, 40)[2]).toBeGreaterThan(150);
  }
  // A painted layer is a PaintImage: read back from its render target.
  await api.replayStroke({ tool: "brush", points: [{ x: 4, y: 4 }, { x: 60, y: 4 }], settings: { size: 6, hardness: 1, opacity: 1 }, color: "#00ff00" });
  expect((await api.layer("flag"))?.painted).toBe(true);
  await api.jpegSettled();
  const painted = (await api.jpegPixels("flag"))!;
  expect(pixel(painted, 32, 4)[1]).toBeGreaterThan(150);
  expect(pixel(painted, 32, 16)[0]).toBeGreaterThan(150);
  expect(pixel(painted, 32, 40)[2]).toBeGreaterThan(150);
});

test("painting a layer with JPEG on shows the stroke while it is painted", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(200, 150);
  await api.addRawLayer(solid(200, 150, [0, 0, 0, 255]), { name: "pic", transform: at(100, 75), filters: fil({ jpeg: 0.5 }) });
  await api.selectLayer("pic");
  // A first stroke, so the layer owns its pixels and the next one paints them in place.
  await api.replayStroke({ tool: "brush", points: [{ x: 20, y: 20 }, { x: 180, y: 20 }], settings: { size: 20, hardness: 1, opacity: 1 }, color: "#ffffff" });
  await api.jpegSettled();
  expect(await api.jpegPixels("pic")).not.toBeNull();

  const box = (await page.getByTestId("canvas").boundingBox())!;
  const v = await api.view();
  const sx = (x: number) => box.x + v.offsetX + x * v.zoom;
  const sy = (y: number) => box.y + v.offsetY + y * v.zoom;
  await page.mouse.move(sx(40), sy(100));
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(sx(40 + i * 12), sy(100));
  // Mid-stroke: the new paint shows (the layer draws without its old JPEG).
  expect(pixel(await api.readViewPixels(), 100, 100)[0]).toBeGreaterThan(200);
  await page.mouse.up();
  await api.jpegSettled();
  // After: the JPEG is made again, including the new paint.
  expect(await api.jpegPixels("pic")).not.toBeNull();
  expect(pixel(await api.readPixels(), 100, 100)[0]).toBeGreaterThan(200);
});

test("golden: adjustments and filters", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(192, 48);
  const looks: Pick<ImageLayer, "adjust" | "filters">[] = [
    {},
    { adjust: adj({ bw: true }) },
    { adjust: adj({ hue: 150, saturation: 1.5 }) },
    { adjust: adj({ brightness: 0.15, contrast: 0.6 }) },
    { filters: fil({ posterize: 3 }) },
    { filters: fil({ deepFry: 1 }) },
  ];
  for (const [i, look] of looks.entries()) {
    await api.addRawLayer(rings(32), { transform: at(16 + i * 32, 24), ...look });
  }
  expect(await toPng(page, await api.readPixels())).toMatchSnapshot("adjustments.png");
});

test.describe("Properties panel", () => {
  test.beforeEach(async ({ page }) => {
    const api = hooks(page);
    await api.newDocument(64, 48);
    await api.addRawLayer(gradient(64, 48), { transform: at(32, 24), name: "pic" });
    await api.selectLayer("pic");
  });

  const pic = async (page: Page) => (await hooks(page).layer("pic"))!;

  test("each adjustment slider is one undo step and changes the picture", async ({ page }) => {
    const api = hooks(page);
    const before = await api.readPixels();
    const depth = await api.undoDepth();
    await page.getByTestId("brightness-slider").fill("30");
    await expect(page.getByTestId("brightness-value")).toHaveText("+30");
    expect((await pic(page)).adjust?.brightness).toBeCloseTo(0.3);
    await page.getByTestId("contrast-slider").fill("-20");
    await page.getByTestId("saturation-slider").fill("150");
    await expect(page.getByTestId("saturation-value")).toHaveText("150%");
    await page.getByTestId("hue-slider").fill("-90");
    await expect(page.getByTestId("hue-value")).toHaveText("-90°");
    const a = (await pic(page)).adjust!;
    expect(a).toMatchObject({ contrast: -0.2, saturation: 1.5, hue: -90 });
    expect(await api.undoDepth()).toBe(depth + 4);
    expect(diff(await api.readPixels(), before)).toBeGreaterThan(20);
    for (let i = 0; i < 4; i++) await page.keyboard.press("Control+z");
    expect((await pic(page)).adjust).toBeUndefined();
    expect(await api.readPixels()).toEqual(before);
  });

  test("dragging a slider previews, then commits once", async ({ page }) => {
    const api = hooks(page);
    const depth = await api.undoDepth();
    const slider = page.getByTestId("hue-slider");
    const box = (await slider.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.5, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.7, y, { steps: 5 });
    await page.mouse.move(box.x + box.width * 0.9, y, { steps: 5 });
    await page.mouse.up();
    expect((await pic(page)).adjust?.hue).toBeGreaterThan(90);
    expect(await api.undoDepth()).toBe(depth + 1);
    expect(await api.undoLabel()).toBe("Change hue");
  });

  test("black & white greys the picture and turns off saturation", async ({ page }) => {
    const api = hooks(page);
    await page.getByTestId("bw-toggle").check();
    await expect(page.getByTestId("saturation-slider")).toBeDisabled();
    const px = await api.readPixels();
    for (let i = 0; i < px.data.length; i += 4) {
      expect(Math.abs(px.data[i]! - px.data[i + 1]!)).toBeLessThanOrEqual(1);
      expect(Math.abs(px.data[i + 1]! - px.data[i + 2]!)).toBeLessThanOrEqual(1);
    }
    await page.getByTestId("reset-adjustments").click();
    expect((await pic(page)).adjust).toBeUndefined();
    await expect(page.getByTestId("reset-adjustments")).toBeDisabled();
    await page.keyboard.press("Control+z");
    expect((await pic(page)).adjust?.bw).toBe(true);
  });

  test("filters: deep fry in one click, needs more JPEG, posterize, reset", async ({ page }) => {
    const api = hooks(page);
    const before = await api.readPixels();
    await page.getByTestId("deep-fry").click();
    expect((await pic(page)).filters).toMatchObject({ deepFry: 1, jpeg: 0.4 });
    await expect(page.getByTestId("deepfry-value")).toHaveText("100%");
    await expect(page.getByTestId("jpeg-value")).toHaveText("40%");
    await api.jpegSettled();
    expect(diff(await api.readPixels(), before)).toBeGreaterThan(40);
    await page.getByTestId("posterize-slider").fill("5");
    await expect(page.getByTestId("posterize-value")).toHaveText("5");
    await page.getByTestId("posterize-slider").fill("1");
    await expect(page.getByTestId("posterize-value")).toHaveText("Off");
    expect((await pic(page)).filters?.posterize).toBe(0);
    await page.getByTestId("jpeg-slider").fill("0");
    await page.getByTestId("deepfry-slider").fill("0");
    expect((await pic(page)).filters).toBeUndefined();
    await expect(page.getByTestId("reset-filters")).toBeDisabled();
    await page.keyboard.press("Control+z");
    await page.getByTestId("reset-filters").click();
    expect((await pic(page)).filters).toBeUndefined();
    expect(await api.readPixels()).toEqual(before);
  });

  test("dragging the JPEG slider ends on the amount it was let go at", async ({ page }) => {
    const api = hooks(page);
    const slider = page.getByTestId("jpeg-slider");
    for (const v of ["20", "50", "90", "60"]) await slider.fill(v);
    await api.jpegSettled();
    const dragged = await api.readPixels();
    await api.newDocument(64, 48);
    await api.addRawLayer(gradient(64, 48), { transform: at(32, 24), name: "pic", filters: fil({ jpeg: 0.6 }) });
    await api.jpegSettled();
    expect(await api.readPixels()).toEqual(dragged);
  });

  test("adjustments travel with duplicated layers", async ({ page }) => {
    await page.getByTestId("hue-slider").fill("45");
    await page.getByTestId("duplicate-layer").click();
    expect((await hooks(page).layer("pic copy"))?.adjust?.hue).toBe(45);
  });
});
