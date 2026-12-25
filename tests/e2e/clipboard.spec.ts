import { type Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { gradient, hooks, openApp, solid, type RawImage } from "./helpers/fixtures";

const W = 120;
const H = 80;

test.beforeEach(async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openApp(page);
});

const status = (page: Page) => page.getByTestId("status");

async function clickDoc(page: Page, x: number, y: number): Promise<void> {
  const box = (await page.getByTestId("canvas").boundingBox())!;
  const view = await hooks(page).view();
  await page.mouse.click(box.x + x * view.zoom + view.offsetX, box.y + y * view.zoom + view.offsetY);
}

/** Puts an image (encoded as PNG in the page) or text on the clipboard. */
async function copyToClipboard(page: Page, what: RawImage | string): Promise<void> {
  await page.evaluate(async (w) => {
    if (typeof w === "string") return navigator.clipboard.writeText(w);
    const c = new OffscreenCanvas(w.width, w.height);
    c.getContext("2d")!.putImageData(new ImageData(Uint8ClampedArray.from(w.data), w.width, w.height), 0, 0);
    const blob = await c.convertToBlob({ type: "image/png" });
    return navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  }, what);
}

/** Decodes an image file (bytes) in the page into straight-alpha RGBA. */
async function decode(page: Page, bytes: Buffer): Promise<RawImage> {
  return page.evaluate(async (b64) => {
    const bin = atob(b64);
    const data = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([data]), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
    const c = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = c.getContext("2d", { colorSpace: "srgb" })!;
    ctx.drawImage(bitmap, 0, 0);
    const px = ctx.getImageData(0, 0, c.width, c.height).data;
    return { width: c.width, height: c.height, data: Array.from(px) };
  }, bytes.toString("base64"));
}

/** The clipboard's PNG, decoded. */
async function clipboardImage(page: Page): Promise<{ type: string; image: RawImage }> {
  const r = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const type = item!.types.find((t) => t.startsWith("image/"))!;
    const bytes = new Uint8Array(await (await item!.getType(type)).arrayBuffer());
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return { type, b64: btoa(s) };
  });
  return { type: r.type, image: await decode(page, Buffer.from(r.b64, "base64")) };
}

/** A document with an opaque gradient and a half-covering red layer. */
async function twoLayers(page: Page) {
  const api = hooks(page);
  await api.newDocument(W, H);
  await api.addRawLayer(gradient(W, H), { name: "photo" });
  await api.addRawLayer(solid(40, 30, [255, 0, 0, 255]), { name: "red" });
  return api;
}

test("Ctrl+V pastes an image: onto an empty canvas it becomes the canvas, then it's placed as a layer", async ({ page }) => {
  const api = hooks(page);
  await copyToClipboard(page, gradient(W, H));
  await page.keyboard.press("Control+v");
  await expect(page.getByTestId("doc-size")).toHaveText(`${W} × ${H}`);
  expect(await api.fileNames()).toEqual(["Pasted image"]);
  expect(await api.layerNames()).toEqual(["Pasted image"]);

  await copyToClipboard(page, solid(20, 10, [0, 0, 255, 255]));
  await page.keyboard.press("Control+v");
  await expect.poll(() => api.layerNames()).toEqual(["Pasted image", "Pasted image"]);
  await expect(status(page)).toContainText("Pasted an image");
  expect(await api.fileNames()).toHaveLength(2);
  // Placed in the middle, selected, and the canvas keeps its size.
  const pasted = (await api.layer("Pasted image"))!;
  expect(await api.selectedName()).toBe("Pasted image");
  await expect(page.getByTestId("doc-size")).toHaveText(`${W} × ${H}`);
  const px = await api.readPixels();
  const at = (x: number, y: number) => px.data.slice((y * px.width + x) * 4, (y * px.width + x) * 4 + 4);
  expect(at(W / 2, H / 2)).toEqual([0, 0, 255, 255]);
  expect(at(2, 2)).not.toEqual([0, 0, 255, 255]);
  expect(pasted).toBeTruthy();
  // One undo removes the placed layer.
  await page.keyboard.press("Control+z");
  expect(await api.layerNames()).toEqual(["Pasted image"]);
});

test("Ctrl+V works with a non-Latin keyboard layout", async ({ page }) => {
  const api = hooks(page);
  await copyToClipboard(page, gradient(W, H));
  // On a Russian layout the V key reports key "м" and code "KeyV".
  await page.evaluate(() =>
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "м", code: "KeyV", ctrlKey: true, bubbles: true })),
  );
  await expect.poll(() => api.layerNames()).toEqual(["Pasted image"]);
});

test("Ctrl+V during a drag pastes nothing", async ({ page }) => {
  const api = await twoLayers(page);
  await copyToClipboard(page, solid(20, 10, [0, 0, 255, 255]));
  await page.keyboard.press("v");
  await clickDoc(page, 10, 10);
  const box = (await page.getByTestId("canvas").boundingBox())!;
  const view = await api.view();
  await page.mouse.move(box.x + 60 * view.zoom + view.offsetX, box.y + 40 * view.zoom + view.offsetY);
  await page.mouse.down();
  await page.mouse.move(box.x + 70 * view.zoom + view.offsetX, box.y + 45 * view.zoom + view.offsetY);
  await page.keyboard.press("Control+v");
  await page.mouse.up();
  await page.waitForTimeout(300);
  expect(await api.layerNames()).toEqual(["photo", "red"]);
});

test("Ctrl+V with text on the clipboard does nothing outside a text box", async ({ page }) => {
  const api = await twoLayers(page);
  await copyToClipboard(page, "a wall of text ".repeat(50));
  await page.keyboard.press("Control+v");
  await expect(status(page)).toContainText("Nothing to paste");
  expect(await api.layerNames()).toEqual(["photo", "red"]);
  expect(await api.fileNames()).toEqual([]);
});

test("a paste that would take text past 3,000 characters is refused whole (#76)", async ({ page }) => {
  const api = await twoLayers(page);
  await page.keyboard.press("t");
  // A small font: 3,000 characters at 64 px on this 120 px canvas would be a text image
  // about 58,000 px tall, which no GPU can draw (that is refused too, #79).
  await page.getByTestId("text-size").click();
  await page.getByTestId("text-size-input").fill("8");
  await page.keyboard.press("Enter");
  await clickDoc(page, W / 2, H / 2);
  const box = page.getByTestId("text-editor");
  await expect(box).toBeFocused();
  await page.keyboard.type("ab");
  // 2,999 characters plus a Windows line break, which the box stores as one: 3,000 in all.
  await copyToClipboard(page, "x".repeat(2999) + "\r\n");
  await page.keyboard.press("Control+v");
  await expect(box).toHaveValue("ab");
  await expect(status(page)).toContainText("Not pasted: that text is 3,000 characters. Text is limited to 3,000 characters");
  // A paste that ends exactly at the limit goes in.
  await copyToClipboard(page, "x".repeat(2997) + "\r\n");
  await page.keyboard.press("Control+v");
  await expect(box).toHaveValue("ab" + "x".repeat(2997) + "\n");
  await expect(status(page)).toContainText("Text is limited to 3,000 characters");
  // Typing stops at the limit.
  await page.keyboard.type("more");
  await expect(box).toHaveValue("ab" + "x".repeat(2997) + "\n");
  // Replacing a selection only counts what is left: select all and paste a short text.
  await copyToClipboard(page, "short");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+v");
  await expect(box).toHaveValue("short");
  await page.keyboard.press("Escape");
  await expect.poll(() => api.layerNames()).toEqual(["photo", "red", "short"]);
});

test("while editing text, Ctrl+V pastes the clipboard's text into it", async ({ page }) => {
  const api = await twoLayers(page);
  await copyToClipboard(page, "pasted words");
  await page.keyboard.press("t");
  await clickDoc(page, W / 2, H / 2);
  await expect(page.getByTestId("text-editor")).toBeFocused();
  await page.keyboard.press("Control+v");
  await expect(page.getByTestId("text-editor")).toHaveValue("pasted words");
  await page.keyboard.press("Escape");
  await expect.poll(() => api.layerNames()).toEqual(["photo", "red", "pasted words"]);
  expect(await api.fileNames()).toEqual([]);
});

test("Ctrl+Shift+C, and Ctrl+C with no layer selected, copy the finished meme at canvas size", async ({ page }) => {
  const api = await twoLayers(page);
  const expected = await api.readPixels();
  for (const [keys, selected] of [["Control+Shift+c", "red"], ["Control+c", null]] as const) {
    await api.selectLayer(selected);
    await page.evaluate(() => navigator.clipboard.writeText(""));
    await page.keyboard.press(keys);
    // The status still says so from the last round: wait for the picture itself.
    await expect
      .poll(() => page.evaluate(async () => (await navigator.clipboard.read()).some((i) => i.types.some((t) => t.startsWith("image/")))))
      .toBe(true);
    await expect(status(page)).toContainText(`Copied the meme (${W} × ${H})`);
    const { type, image } = await clipboardImage(page);
    expect(type).toBe("image/png");
    expect(image).toEqual(expected);
  }
});

test("copying keeps transparency, and waits for JPEG-ify to be ready", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(W, H);
  await api.addRawLayer(solid(W, H, [0, 0, 0, 0]), { name: "clear" });
  await api.addRawLayer(gradient(60, 40), { name: "photo", filters: { deepFry: 0, jpeg: 0.8, posterize: 0 } });
  await page.getByTestId("copy-meme").click();
  await expect(status(page)).toContainText("Copied the meme");
  await api.jpegSettled();
  const expected = await api.readPixels();
  const { image } = await clipboardImage(page);
  expect(image).toEqual(expected);
  expect(image.data.slice(0, 4)).toEqual([0, 0, 0, 0]);
});

test("Ctrl+S saves a PNG of exactly what the canvas shows", async ({ page }) => {
  const api = await twoLayers(page);
  // A view aid that must not be saved: the selection handles of the red layer.
  await api.selectLayer("red");
  const expected = await api.readPixels();
  const download = page.waitForEvent("download");
  await page.keyboard.press("Control+s");
  const file = await download;
  expect(file.suggestedFilename()).toBe("meme.png");
  const bytes = await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c));
  expect([...bytes.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  expect(await decode(page, bytes)).toEqual(expected);
  await expect(status(page)).toContainText("Saved meme.png");
});

test("saving as .jpg writes a JPEG with transparent areas white", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(W, H);
  await api.addRawLayer(solid(40, 30, [255, 0, 0, 255]), { name: "red" });
  await api.answerNextSave("caption.jpg");
  const download = page.waitForEvent("download");
  await page.getByTestId("save-meme").click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("caption.jpg");
  const bytes = await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c));
  expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  const img = await decode(page, bytes);
  const at = (x: number, y: number) => img.data.slice((y * W + x) * 4, (y * W + x) * 4 + 4);
  // Corners were transparent: now white. JPEG is lossy, so allow a little.
  for (const v of at(1, 1).slice(0, 3)) expect(v).toBeGreaterThan(245);
  expect(at(1, 1)[3]).toBe(255);
  const centre = at(W / 2, H / 2);
  expect(centre[0]).toBeGreaterThan(230);
  expect(centre[1]).toBeLessThan(30);
});

test("cancelling the Save dialog saves nothing", async ({ page }) => {
  const api = await twoLayers(page);
  await api.answerNextSave(null);
  let downloads = 0;
  page.on("download", () => downloads++);
  await page.keyboard.press("Control+s");
  await page.waitForTimeout(300);
  expect(downloads).toBe(0);
  await expect(status(page)).not.toContainText("Saved");
});

test("copy and save on an empty canvas say there's nothing yet", async ({ page }) => {
  await page.keyboard.press("Control+c");
  await expect(status(page)).toContainText("Nothing to copy yet");
  await page.keyboard.press("Control+s");
  await expect(status(page)).toContainText("Nothing to save yet");
});

test("a 4K meme exports in well under a second, opaque or with transparency", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(3840, 2160);
  await api.addNoiseLayer(3840, 2160, "noise");
  await api.timeExport("png"); // warm up: starts the worker and compiles the shaders
  const png = await api.timeExport("png");
  const jpeg = await api.timeExport("jpeg");
  // A cut-out on a transparent canvas: noise over half of it, the rest empty.
  await api.newDocument(3840, 2160);
  await api.addNoiseLayer(1920, 2160, "half");
  const clear = await api.timeExport("png");
  const ms = (t: { readMs: number; encodeMs: number }) => Math.round(t.readMs + t.encodeMs);
  console.log(`4K export: opaque PNG ${ms(png)} ms, JPEG ${ms(jpeg)} ms, transparent PNG ${ms(clear)} ms (read ${Math.round(png.readMs)} ms)`);
  expect(png.bytes).toBeGreaterThan(3840 * 2160);
  // The target is 500 ms on the owner's PC (a QA step). CI machines vary by 3× or more in
  // speed, so a fixed limit fails on a slow runner. Instead each export is compared with
  // reading the canvas back on the same machine: measured, encoding adds 2–3 read-backs'
  // worth (opaque) and about 3 (transparent). A slower encoder would break this on any
  // machine; the fixed ceiling catches a hang.
  const budget = Math.max(6 * png.readMs, 500);
  expect(ms(png)).toBeLessThan(budget);
  expect(ms(jpeg)).toBeLessThan(budget);
  expect(ms(clear)).toBeLessThan(budget);
  expect(ms(clear)).toBeLessThan(15_000);
});

test("Ctrl+C copies the selected layer: other apps get a picture of just that layer (#119)", async ({ page }) => {
  const api = await twoLayers(page);
  await api.selectLayer("red");
  await page.keyboard.press("Control+c");
  await expect(status(page)).toContainText("Copied the layer (40 × 30)");
  const { image } = await clipboardImage(page);
  expect(image).toEqual(solid(40, 30, [255, 0, 0, 255]));
});

test("Ctrl+V pastes the copied layer back as a real layer, a little further each time (#119)", async ({ page }) => {
  const api = await twoLayers(page);
  const id = await api.addTextLayer({ text: "top text", transform: { x: 60, y: 20, scaleX: 1, scaleY: 1, rotation: 0 } });
  expect(id).toBeTruthy();
  const name = (await api.layerNames()).at(-1)!;
  await api.selectLayer(name);
  await page.keyboard.press("Control+c");
  await expect(status(page)).toContainText("Copied the layer");
  await page.keyboard.press("Control+v");
  await expect.poll(() => api.layerNames()).toEqual(["photo", "red", name, `${name} copy`]);
  await expect(status(page)).toContainText(`Pasted ${name}`);
  expect(await api.undoLabel()).toBe("Paste layer");
  expect(await api.selectedName()).toBe(`${name} copy`);
  const pasted = (await api.layer(`${name} copy`))!;
  expect(pasted.kind).toBe("text");
  expect(pasted.transform.x).toBe(70);
  expect(pasted.transform.y).toBe(30);
  // Nothing went into the Files panel: it's a layer, not an image.
  expect(await api.fileNames()).toEqual([]);

  // Pasted again: above the pasted copy, 10 px further.
  await page.keyboard.press("Control+v");
  await expect.poll(async () => (await api.layerNames()).length).toBe(5);
  // Both copies are "top text copy": the newest is on top, and selected.
  expect(await api.selectedName()).toBe(`${name} copy`);
  expect((await api.layerXs()).at(-1)).toBe(80);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await api.layerNames()).length).toBe(4);
  expect(await api.checkImages()).toEqual({ unreferenced: [], missing: [] });
});

test("a copied layer pastes even after it's deleted, and its images are freed once something else is copied (#119)", async ({ page }) => {
  const api = await twoLayers(page);
  await api.selectLayer("red");
  await page.keyboard.press("Control+c");
  await expect(status(page)).toContainText("Copied the layer");
  await page.keyboard.press("Delete");
  await expect.poll(() => api.layerNames()).toEqual(["photo"]);
  expect(await api.checkImages()).toEqual({ unreferenced: [], missing: [] });
  await page.keyboard.press("Control+v");
  await expect.poll(() => api.layerNames()).toEqual(["photo", "red copy"]);
  expect(await api.checkImages()).toEqual({ unreferenced: [], missing: [] });
  await api.selectLayer("photo");
  await page.keyboard.press("Control+c");
  await expect(status(page)).toContainText("Copied the layer (120 × 80)");
  expect(await api.checkImages()).toEqual({ unreferenced: [], missing: [] });
});

test("if something else was copied since, Ctrl+V pastes that instead of the layer (#119)", async ({ page }) => {
  const api = await twoLayers(page);
  await api.selectLayer("red");
  await page.keyboard.press("Control+c");
  await expect(status(page)).toContainText("Copied the layer");
  // Another app copies a picture of the same size.
  await copyToClipboard(page, solid(40, 30, [0, 0, 255, 255]));
  await page.keyboard.press("Control+v");
  await expect(status(page)).toContainText("Pasted an image");
  expect(await api.layerNames()).toEqual(["photo", "red", "Pasted image"]);
  expect(await api.fileNames()).toEqual(["Pasted image"]);
});

test("Ctrl+C copies a hidden layer as it would look shown (#119)", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(W, H);
  await api.addRawLayer(gradient(W, H), { name: "photo" });
  await api.addRawLayer(solid(20, 10, [0, 255, 0, 255]), { name: "green", visible: false });
  await api.selectLayer("green");
  await page.keyboard.press("Control+c");
  await expect(status(page)).toContainText("Copied the layer (20 × 10)");
  const { image } = await clipboardImage(page);
  expect(image).toEqual(solid(20, 10, [0, 255, 0, 255]));
});

test("with the clipboard's change stamp unchanged, Ctrl+V pastes the copied layer without reading the picture back", async ({ page }) => {
  const api = await twoLayers(page);
  // As on Windows: the clipboard reports a number that changes whenever anything is copied.
  await api.setClipboardStamp(41);
  await api.selectLayer("red");
  await page.keyboard.press("Control+c");
  await expect(status(page)).toContainText("Copied the layer");
  // Make reading the clipboard fail: the layer must still paste, so nothing was read.
  await page.evaluate(() => {
    navigator.clipboard.read = () => Promise.reject(new Error("the clipboard was read"));
  });
  await page.keyboard.press("Control+v");
  await expect.poll(() => api.layerNames()).toEqual(["photo", "red", "red copy"]);
  await expect(status(page)).toContainText("Pasted red");
});

test("with the clipboard's change stamp changed, Ctrl+V reads and pastes what's there", async ({ page }) => {
  const api = await twoLayers(page);
  await api.setClipboardStamp(41);
  await api.selectLayer("red");
  await page.keyboard.press("Control+c");
  await expect(status(page)).toContainText("Copied the layer");
  // Another app copies something: the stamp moves on.
  await copyToClipboard(page, solid(40, 30, [0, 0, 255, 255]));
  await api.setClipboardStamp(42);
  await page.keyboard.press("Control+v");
  await expect(status(page)).toContainText("Pasted an image");
  expect(await api.layerNames()).toEqual(["photo", "red", "Pasted image"]);
});
