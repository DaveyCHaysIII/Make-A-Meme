import { expect, test } from "./helpers/test";
import { BLEND_MODES, EMPTY_DOC, insertLayer, resizeCanvas, type Doc, type ImageLayer } from "../../src/model/document";
import { maxChannelDiff, type RgbaImage } from "../../src/render/pixels";
import { referenceComposite } from "../../src/render/reference";
import { SHAPES } from "./helpers/shapes";
import { gradient, hooks, openApp, rings, solid, toPng, type RawImage } from "./helpers/fixtures";

interface FixtureLayer {
  image: RawImage;
  props: Pick<ImageLayer, "transform"> & Partial<Pick<ImageLayer, "opacity" | "blendMode" | "visible" | "cutout">>;
}

/** Builds the same document in the page (GPU) and in Node (CPU reference). */
async function renderBoth(
  page: import("@playwright/test").Page,
  w: number,
  h: number,
  layers: FixtureLayer[],
  ghost?: { index: number; alpha: number },
  region?: { x: number; y: number; width: number; height: number },
) {
  const api = hooks(page);
  await api.newDocument(w, h);
  let doc: Doc = resizeCanvas(EMPTY_DOC, w, h);
  const images = new Map<string, RgbaImage>();
  const pageIds: string[] = [];
  for (const [i, l] of layers.entries()) {
    pageIds.push(await api.addRawLayer(l.image, l.props));
    const id = `L${i}`;
    images.set(id, { width: l.image.width, height: l.image.height, data: Uint8Array.from(l.image.data) });
    doc = insertLayer(doc, {
      kind: "image",
      id,
      name: id,
      imageId: id,
      width: l.image.width,
      height: l.image.height,
      visible: l.props.visible ?? true,
      opacity: l.props.opacity ?? 1,
      blendMode: l.props.blendMode ?? "normal",
      transform: l.props.transform,
      ...(l.props.cutout ? { cutout: l.props.cutout } : {}),
    });
  }
  const gpu = await api.readPixels(false, ghost && { layerId: pageIds[ghost.index]!, alpha: ghost.alpha }, region);
  const cpu = referenceComposite(doc, images, { ...(ghost ? { ghost: { layerId: `L${ghost.index}`, alpha: ghost.alpha } } : {}), ...(region ? { region } : {}) });
  return { gpu: { ...gpu, data: Uint8Array.from(gpu.data) }, cpu };
}

const at = (x: number, y: number, scale = 1, rotation = 0) => ({ x, y, scaleX: scale, scaleY: scale, rotation });

test.beforeEach(async ({ page }) => openApp(page));

for (const mode of BLEND_MODES) {
  test(`GPU matches CPU reference: ${mode}, aligned`, async ({ page }) => {
    const { gpu, cpu } = await renderBoth(page, 48, 32, [
      { image: gradient(48, 32), props: { transform: at(24, 16) } },
      { image: rings(24), props: { transform: at(30, 14), blendMode: mode, opacity: 0.8 } },
    ]);
    expect(maxChannelDiff(gpu, cpu)).toBeLessThanOrEqual(1);
  });
}

test("GPU matches CPU reference: scaled, rotated and translucent layers", async ({ page }) => {
  const { gpu, cpu } = await renderBoth(page, 64, 64, [
    { image: solid(8, 8, [255, 255, 255, 255]), props: { transform: at(32, 32, 8) } },
    { image: gradient(20, 12, 200), props: { transform: at(30, 34, 1.7, 0.5), blendMode: "multiply" } },
    { image: rings(16), props: { transform: at(40, 22, 1.3, -0.3), opacity: 0.6, blendMode: "screen" } },
    { image: solid(4, 4, [255, 0, 0, 255]), props: { transform: at(10, 10), visible: false } },
  ]);
  // Bilinear filtering precision differs slightly between GPUs.
  expect(maxChannelDiff(gpu, cpu)).toBeLessThanOrEqual(3);
});

test("GPU matches CPU reference: a region past the canvas, as the crop frame takes it (#102)", async ({ page }) => {
  const { gpu, cpu } = await renderBoth(
    page,
    48,
    32,
    [
      { image: gradient(48, 32), props: { transform: at(24, 16) } },
      // Hangs off the top-right corner, rotated.
      { image: rings(24), props: { transform: at(46, 4, 1.2, 0.4), opacity: 0.8 } },
    ],
    undefined,
    { x: -6, y: -10, width: 70, height: 30 },
  );
  expect([gpu.width, gpu.height]).toEqual([70, 30]);
  expect(maxChannelDiff(gpu, cpu)).toBeLessThanOrEqual(3);
});

test("GPU matches CPU reference: small layers drawn in their own box (speed pass)", async ({ page }) => {
  // Small layers are drawn only inside their bounding box; the rest must stay as it was.
  // Overlapping boxes, rotation, blend modes, a layer partly and one wholly off the
  // drawn region, and a region that starts off the canvas.
  const { gpu, cpu } = await renderBoth(
    page,
    96,
    64,
    [
      { image: gradient(96, 64), props: { transform: at(48, 32) } },
      { image: rings(16), props: { transform: at(20, 20, 1, 0.7), blendMode: "multiply" } },
      { image: rings(16), props: { transform: at(28, 24, 1.2, -0.4), blendMode: "screen", opacity: 0.7 } },
      { image: gradient(30, 8, 90), props: { transform: at(70, 50, 1, 0.2), blendMode: "overlay" } },
      { image: rings(12), props: { transform: at(94, 2, 1, 0.3) } },
      { image: rings(12), props: { transform: at(300, 300) } },
      // A big layer after the small ones: drawn over the whole target again.
      { image: gradient(80, 60, 40), props: { transform: at(50, 30), blendMode: "multiply", opacity: 0.5 } },
      { image: rings(10), props: { transform: at(60, 30, 0.8) } },
    ],
    undefined,
    { x: -4, y: -6, width: 104, height: 72 },
  );
  expect(maxChannelDiff(gpu, cpu)).toBeLessThanOrEqual(3);
});

test("GPU matches CPU reference: cut-out layers (hard, feathered, inverted, hole), rotated", async ({ page }) => {
  const { gpu, cpu } = await renderBoth(page, 96, 72, [
    { image: gradient(96, 72), props: { transform: at(48, 36) } },
    { image: rings(64), props: { transform: at(30, 34, 0.9, 0.4), cutout: SHAPES.star! } },
    { image: rings(64), props: { transform: at(66, 36, 1.1), cutout: { ...SHAPES.feathered!, invert: true }, opacity: 0.8 } },
    { image: rings(64), props: { transform: at(48, 40, 0.6, -0.2), cutout: SHAPES.hole!, blendMode: "multiply" } },
  ]);
  let over = 0;
  for (let i = 0; i < gpu.data.length; i += 4) {
    let d = 0;
    for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(gpu.data[i + c]! - cpu.data[i + c]!));
    if (d > 4) over++;
  }
  // Away from hard cut edges the match is as close as for plain layers. On an edge, a mask
  // sample lying exactly on the line can go either way (a quarter of the pixel's alpha).
  expect(over).toBeLessThan((gpu.data.length / 4) * 0.005);
  expect(maxChannelDiff(gpu, cpu)).toBeLessThanOrEqual(64);
});

test("GPU matches CPU reference: the Scissors ghost shows only that layer's hidden part", async ({ page }) => {
  const { gpu, cpu } = await renderBoth(
    page,
    96,
    72,
    [
      { image: gradient(96, 72), props: { transform: at(48, 36) } },
      { image: rings(64), props: { transform: at(30, 34, 0.9, 0.4), cutout: SHAPES.hole! } },
      { image: rings(64), props: { transform: at(66, 36, 1.1), cutout: { ...SHAPES.feathered!, invert: true }, opacity: 0.8 } },
    ],
    { index: 2, alpha: 0.3 },
  );
  let over = 0;
  for (let i = 0; i < gpu.data.length; i += 4) {
    let d = 0;
    for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(gpu.data[i + c]! - cpu.data[i + c]!));
    if (d > 4) over++;
  }
  expect(over).toBeLessThan((gpu.data.length / 4) * 0.005);
  expect(maxChannelDiff(gpu, cpu)).toBeLessThanOrEqual(64);
});

test("golden: Scissors ghost on a cut-out layer", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(96, 64);
  await api.addRawLayer(gradient(96, 64), { transform: at(48, 32) });
  const id = await api.addRawLayer(rings(64), { transform: at(48, 32), cutout: SHAPES.hole! });
  expect(await toPng(page, await api.readPixels(false, { layerId: id, alpha: 0.3 }))).toMatchSnapshot("ghost.png");
});

test("golden: cut-out layers", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(160, 64);
  await api.addRawLayer(gradient(160, 64), { transform: at(80, 32) });
  const shapes = [SHAPES.star!, SHAPES.feathered!, { ...SHAPES.star!, invert: true }, SHAPES.hole!];
  for (const [i, cutout] of shapes.entries()) {
    await api.addRawLayer(rings(64), { transform: at(20 + i * 40, 32, 0.6), cutout });
  }
  expect(await toPng(page, await api.readPixels())).toMatchSnapshot("cutouts.png");
});

test("golden: composited fixture document", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(96, 64);
  await api.addRawLayer(gradient(96, 64), { transform: at(48, 32) });
  await api.addRawLayer(rings(40), { transform: at(30, 30, 1, 0.3), blendMode: "overlay" });
  await api.addRawLayer(rings(30), { transform: at(70, 36), opacity: 0.5 });
  expect(await toPng(page, await api.readPixels())).toMatchSnapshot("composite.png");
});

test("golden: viewport shows the document over a checkerboard inside the surround", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 370 });
  await page.keyboard.press("Tab"); // canvas only
  const api = hooks(page);
  await api.newDocument(200, 120);
  await api.addRawLayer(rings(100), { transform: at(100, 60) });
  await api.render();
  await expect(page.getByTestId("canvas")).toHaveScreenshot("viewport.png");
});

test("recovers from a lost WebGL context", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(8, 8);
  await api.addRawLayer(solid(8, 8, [0, 255, 0, 255]), { transform: at(4, 4) });
  await page.evaluate(async () => {
    const gl = document.querySelector("canvas")!.getContext("webgl2")!;
    const ext = gl.getExtension("WEBGL_lose_context")!;
    const restored = new Promise((r) => gl.canvas.addEventListener("webglcontextrestored", r, { once: true }));
    ext.loseContext();
    await new Promise((r) => setTimeout(r, 50));
    ext.restoreContext();
    await restored;
  });
  const px = await api.readPixels();
  expect(px.data.slice(0, 4)).toEqual([0, 255, 0, 255]);
  await expect(page.getByTestId("status")).not.toContainText("Graphics reset");
});

test("zoomed-out view averages detail instead of aliasing", async ({ page }) => {
  await page.setViewportSize({ width: 300, height: 330 });
  await page.keyboard.press("Tab"); // canvas only
  const api = hooks(page);
  await api.newDocument(1024, 1024);
  // One-pixel black/white stripes: averaged they are mid-grey, aliased they show bands.
  const stripes = { width: 1024, height: 4, data: Array.from({ length: 1024 * 4 }, (_, i) => ((i % 1024) % 2 ? [255, 255, 255, 255] : [0, 0, 0, 255])).flat() };
  await api.addRawLayer(stripes, { transform: { x: 512, y: 512, scaleX: 1, scaleY: 256, rotation: 0 } });
  await api.render();
  const shot = await page.getByTestId("canvas").screenshot();
  const spread = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height);
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const row = g.getImageData(Math.floor(img.width * 0.3), Math.floor(img.height / 2), Math.floor(img.width * 0.4), 1).data;
    let min = 255, max = 0;
    for (let i = 0; i < row.length; i += 4) { min = Math.min(min, row[i]!); max = Math.max(max, row[i]!); }
    return max - min;
  }, shot.toString("base64"));
  expect(spread).toBeLessThan(40);
});
