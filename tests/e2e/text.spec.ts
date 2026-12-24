import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { type Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { hooks, openApp, solid, toPng } from "./helpers/fixtures";

const require = createRequire(import.meta.url);
/** Creepster (SIL Open Font License): a test fixture only, never shipped in the app. */
const CREEPSTER = readFileSync(require.resolve("@fontsource/creepster/files/creepster-latin-400-normal.woff2")).toString("base64");

const W = 400;
const H = 300;

test.beforeEach(async ({ page }) => {
  await openApp(page);
  const api = hooks(page);
  await api.newDocument(W, H);
  await api.addRawLayer(solid(W, H, [50, 80, 130, 255]), { name: "photo" });
});

/** A document point's position on the page. */
async function pagePoint(page: Page, x: number, y: number): Promise<[number, number]> {
  const box = (await page.getByTestId("canvas").boundingBox())!;
  const view = await hooks(page).view();
  return [box.x + x * view.zoom + view.offsetX, box.y + y * view.zoom + view.offsetY];
}

async function clickDoc(page: Page, x: number, y: number): Promise<void> {
  await page.mouse.click(...(await pagePoint(page, x, y)));
}

const textLayer = async (page: Page, name: string) => {
  const l = (await hooks(page).layer(name)) as unknown as
    | { text: string; style: { font: string; size: number; outlineWidth: number; align: string }; boxWidth?: number; anchor: string; width: number; height: number; transform: { x: number; y: number; scaleX: number; scaleY: number } }
    | undefined;
  return l;
};

test("T, click and type adds a text layer as one undo step", async ({ page }) => {
  const api = hooks(page);
  await page.keyboard.press("t");
  await expect(page.getByTestId("tool-text")).toHaveAttribute("aria-pressed", "true");
  await clickDoc(page, 200, 100);
  await expect(page.getByTestId("text-editor")).toBeFocused();
  await page.keyboard.type("Hello");
  await page.keyboard.press("Enter");
  await page.keyboard.type("world");
  // Shown while typing, committed only when editing ends.
  expect(await api.layerNames()).toEqual(["photo"]);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("text-editor")).toHaveCount(0);
  expect(await api.layerNames()).toEqual(["photo", "Hello"]);
  const layer = (await textLayer(page, "Hello"))!;
  expect(layer.text).toBe("Hello\nworld");
  expect(layer.style).toMatchObject({ font: "Anton", align: "center" });
  expect(await api.undoLabel()).toBe("Add text");
  const depth = await api.undoDepth();
  await page.keyboard.press("Control+z");
  expect(await api.layerNames()).toEqual(["photo"]);
  expect(await api.undoDepth()).toBe(depth - 1);
  await page.keyboard.press("Control+y");
  expect(await api.layerNames()).toEqual(["photo", "Hello"]);
});

test("the text is drawn into the canvas, white with a black outline", async ({ page }) => {
  const api = hooks(page);
  await page.keyboard.press("t");
  await clickDoc(page, 200, 100);
  await page.keyboard.type("IIIII");
  await page.keyboard.press("Escape");
  const { data } = await api.readPixels();
  let white = 0;
  let black = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i]! > 240 && data[i + 1]! > 240 && data[i + 2]! > 240) white++;
    if (data[i]! < 15 && data[i + 1]! < 15 && data[i + 2]! < 15) black++;
  }
  expect(white).toBeGreaterThan(500);
  expect(black).toBeGreaterThan(200);
});

test("typing never triggers shortcuts", async ({ page }) => {
  const api = hooks(page);
  await page.keyboard.press("t");
  await clickDoc(page, 200, 100);
  await page.keyboard.type("vsbe[]ci ");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Delete");
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("tool-text")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("text-editor").focus();
  await page.keyboard.press("Escape");
  expect(await api.layerNames()).toEqual(["photo", "vsbe[]ci"]);
});

test("a click outside ends editing, and empty text leaves no layer", async ({ page }) => {
  const api = hooks(page);
  await page.keyboard.press("t");
  await clickDoc(page, 100, 100);
  await expect(page.getByTestId("text-editor")).toBeVisible();
  await clickDoc(page, 300, 250);
  await expect(page.getByTestId("text-editor")).toHaveCount(0);
  expect(await api.layerNames()).toEqual(["photo"]);
  expect(await api.undoLabel()).not.toBe("Add text");

  await clickDoc(page, 100, 100);
  await page.keyboard.type("kept");
  await clickDoc(page, 300, 250);
  expect(await api.layerNames()).toEqual(["photo", "kept"]);
  expect(await api.textEditing()).toBe(false);
});

test("double-clicking text with the Move tool edits it, as one undo step", async ({ page }) => {
  const api = hooks(page);
  await api.addTextLayer({ text: "before", transform: { x: 200, y: 150, scaleX: 1, scaleY: 1, rotation: 0 } });
  await page.keyboard.press("v");
  await page.mouse.dblclick(...(await pagePoint(page, 200, 150)));
  await expect(page.getByTestId("text-editor")).toBeFocused();
  await expect(page.getByTestId("tool-text")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Control+a");
  await page.keyboard.type("after edit");
  await page.keyboard.press("Escape");
  expect(await api.layerNames()).toEqual(["photo", "after edit"]);
  expect(await api.undoLabel()).toBe("Edit text");
  await page.keyboard.press("Control+z");
  expect(await api.layerNames()).toEqual(["photo", "before"]);
  expect((await textLayer(page, "before"))!.text).toBe("before");
});

test("clicking text with the Text tool edits it, and emptying it removes the layer", async ({ page }) => {
  const api = hooks(page);
  await api.addTextLayer({ text: "gone", transform: { x: 200, y: 150, scaleX: 1, scaleY: 1, rotation: 0 } });
  await page.keyboard.press("t");
  await clickDoc(page, 200, 150);
  await expect(page.getByTestId("text-editor")).toHaveValue("gone");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Escape");
  expect(await api.layerNames()).toEqual(["photo"]);
  await page.keyboard.press("Control+z");
  expect(await api.layerNames()).toEqual(["photo", "gone"]);
});

test("the text box sits over the text: same size, place and rotation", async ({ page }) => {
  const api = hooks(page);
  await api.addTextLayer({ text: "tilted", transform: { x: 200, y: 150, scaleX: 1, scaleY: 1, rotation: Math.PI / 6 } });
  await page.keyboard.press("t");
  await clickDoc(page, 200, 150);
  const editor = page.getByTestId("text-editor");
  await expect(editor).toBeVisible();
  const layer = (await textLayer(page, "tilted"))!;
  const view = await api.view();
  const box = (await editor.boundingBox())!;
  const canvas = (await page.getByTestId("canvas").boundingBox())!;
  // The rotated box's bounds, centred on the layer.
  const cx = canvas.x + 200 * view.zoom + view.offsetX;
  const cy = canvas.y + 150 * view.zoom + view.offsetY;
  expect(Math.abs(box.x + box.width / 2 - cx)).toBeLessThan(1.5);
  expect(Math.abs(box.y + box.height / 2 - cy)).toBeLessThan(1.5);
  const c = Math.cos(Math.PI / 6);
  const s = Math.sin(Math.PI / 6);
  expect(box.width).toBeCloseTo((layer.width * c + layer.height * s) * view.zoom, 0);
});

test("Top text and Bottom text make captions as wide as the canvas", async ({ page }) => {
  const api = hooks(page);
  await page.keyboard.press("t");
  await page.getByTestId("preset-top").click();
  await expect(page.getByTestId("text-editor")).toBeFocused();
  await page.keyboard.type("top of the meme");
  await page.getByTestId("preset-bottom").click();
  await expect(page.getByTestId("text-editor")).toBeFocused();
  await page.keyboard.type("bottom of the meme");
  await page.keyboard.press("Escape");
  expect(await api.layerNames()).toEqual(["photo", "top of the meme", "bottom of the meme"]);
  const top = (await textLayer(page, "top of the meme"))!;
  const bottom = (await textLayer(page, "bottom of the meme"))!;
  for (const l of [top, bottom]) {
    expect(l.style).toMatchObject({ font: "Anton", align: "center" });
    expect(l.width).toBe(l.boxWidth);
    expect(l.boxWidth).toBeGreaterThan(W * 0.9);
    expect(l.transform.x).toBe(W / 2);
  }
  expect(top.anchor).toBe("top");
  expect(bottom.anchor).toBe("bottom");
  // Each hugs its edge, within the margin.
  expect(top.transform.y - top.height / 2).toBeLessThan(H * 0.06);
  expect(H - (bottom.transform.y + bottom.height / 2)).toBeLessThan(H * 0.06);
});

test("a long caption wraps inside its box and keeps its size", async ({ page }) => {
  await page.keyboard.press("t");
  await page.getByTestId("preset-top").click();
  await page.keyboard.type("one");
  const short = (await page.getByTestId("text-editor").boundingBox())!;
  await page.keyboard.type(" two three four five six seven eight nine ten");
  const long = (await page.getByTestId("text-editor").boundingBox())!;
  await page.keyboard.press("Escape");
  const name = (await hooks(page).layerNames())[1]!;
  expect(name).toMatch(/^one two three .*…$/);
  const l = (await textLayer(page, name))!;
  expect(l.width).toBe(l.boxWidth);
  expect(long.height).toBeGreaterThan(short.height * 2);
  // The top edge stayed put as the caption grew.
  expect(Math.abs(long.y - short.y)).toBeLessThan(1);
});

test("text placed with a click wraps inside the canvas and stays on it (#74)", async ({ page }) => {
  const api = hooks(page);
  const margin = 9; // 3% of the shorter side
  await page.keyboard.press("t");
  // Near the left edge, so the growing text has to move inward to stay on the canvas.
  await clickDoc(page, 60, 100);
  await page.keyboard.type("hi");
  await page.keyboard.press("Escape");
  const short = (await textLayer(page, "hi"))!;
  // Short text is only as wide as itself, and has no fixed box.
  expect(short.width).toBeLessThan(120);
  expect(short.boxWidth).toBeUndefined();
  await clickDoc(page, 200, 220);
  await expect(page.getByTestId("text-editor")).toBeFocused();
  // A long paste, typed in one go.
  await page.keyboard.insertText("when the meme is so long that it would never fit on one line of the picture at all");
  await page.keyboard.press("Escape");
  const name = (await api.layerNames())[2]!;
  const long = (await textLayer(page, name))!;
  expect(long.width).toBeLessThanOrEqual(W - 2 * margin);
  expect(long.height).toBeGreaterThan(short.height * 2.5);
  expect(long.transform.x - long.width / 2).toBeGreaterThanOrEqual(margin - 0.5);
  expect(long.transform.x + long.width / 2).toBeLessThanOrEqual(W - margin + 0.5);
  expect(long.boxWidth).toBeUndefined();
  await page.keyboard.press("Control+z");
  expect(await api.layerNames()).toEqual(["photo", "hi"]);
});

test("text near an edge moves inward as it grows (#74)", async ({ page }) => {
  await page.keyboard.press("t");
  await clickDoc(page, 30, 100);
  await page.keyboard.type("a wider line of text");
  await page.keyboard.press("Escape");
  const l = (await textLayer(page, "a wider line of text"))!;
  expect(l.transform.x - l.width / 2).toBeGreaterThanOrEqual(8.5);
});

test("text the user put past an edge stays there when it is edited (#74)", async ({ page }) => {
  const api = hooks(page);
  await api.addTextLayer({ text: "edge", maxWidth: 382, style: { size: 40 }, transform: { x: 395, y: 150, scaleX: 1, scaleY: 1, rotation: 0 } });
  await page.keyboard.press("t");
  await clickDoc(page, 390, 150);
  await expect(page.getByTestId("text-editor")).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.type("s");
  await page.keyboard.press("Escape");
  const l = (await textLayer(page, "edges"))!;
  expect(l.transform.x + l.width / 2).toBeGreaterThan(W);
});

test("dragging a corner with the Move tool changes the font size, drawn sharp", async ({ page }) => {
  const api = hooks(page);
  await api.addTextLayer({ text: "BIG", style: { size: 40 }, transform: { x: 150, y: 120, scaleX: 1, scaleY: 1, rotation: 0 } });
  await page.keyboard.press("v");
  await clickDoc(page, 150, 120);
  const before = (await textLayer(page, "BIG"))!;
  const handle = (await page.getByTestId("handle-se").boundingBox())!;
  const view = await api.view();
  await page.mouse.move(handle.x + 5, handle.y + 5);
  await page.mouse.down();
  await page.mouse.move(handle.x + 5 + before.width * view.zoom, handle.y + 5 + before.height * view.zoom, { steps: 5 });
  await page.mouse.up();
  const after = (await textLayer(page, "BIG"))!;
  expect(after.style.size).toBeGreaterThan(70);
  expect(after.style.size).toBeLessThan(90);
  expect(after.style.outlineWidth).toBeGreaterThan(before.style.outlineWidth);
  // Re-rendered at the new size rather than stretched.
  expect(after.transform.scaleX).toBe(1);
  expect(after.transform.scaleY).toBe(1);
  expect(after.width).toBeGreaterThan(before.width * 1.6);
  // The opposite corner stayed put.
  expect(after.transform.x - after.width / 2).toBeCloseTo(before.transform.x - before.width / 2, -0.5);
  expect(after.transform.y - after.height / 2).toBeCloseTo(before.transform.y - before.height / 2, -0.5);
  expect(await api.undoLabel()).toBe("Resize text");
  // Text has no top and bottom handles: its height follows its lines.
  await expect(page.getByTestId("handle-n")).toHaveCount(0);
});

test("dragging a side with the Move tool re-wraps the text to a new box width", async ({ page }) => {
  const api = hooks(page);
  await api.addTextLayer({ text: "one two three four", boxWidth: 300, style: { size: 30 }, transform: { x: 200, y: 150, scaleX: 1, scaleY: 1, rotation: 0 } });
  await page.keyboard.press("v");
  await clickDoc(page, 200, 150);
  const before = (await textLayer(page, "one two three four"))!;
  const handle = (await page.getByTestId("handle-e").boundingBox())!;
  const view = await api.view();
  await page.mouse.move(handle.x + 5, handle.y + 5);
  await page.mouse.down();
  await page.mouse.move(handle.x + 5 - 180 * view.zoom, handle.y + 5, { steps: 5 });
  await page.mouse.up();
  const after = (await textLayer(page, "one two three four"))!;
  expect(after.boxWidth).toBeCloseTo(120, -1);
  expect(after.style.size).toBe(30);
  expect(after.height).toBeGreaterThan(before.height * 1.5);
  expect(await api.undoLabel()).toBe("Resize text box");
});

test("tool options change the selected text, as one undo step each", async ({ page }) => {
  const api = hooks(page);
  await api.addTextLayer({ text: "styled", transform: { x: 200, y: 150, scaleX: 1, scaleY: 1, rotation: 0 } });
  await api.selectLayer("styled");
  await page.keyboard.press("t");
  await page.getByTestId("text-size").click();
  await page.getByTestId("text-size-input").fill("90");
  await page.keyboard.press("Enter");
  expect((await textLayer(page, "styled"))!.style.size).toBe(90);
  expect(await api.undoLabel()).toBe("Text style");
  await page.getByTestId("text-align").click();
  expect((await textLayer(page, "styled"))!.style.align).toBe("right");
  await page.getByTestId("text-outline-width").click();
  await page.getByTestId("text-outline-width-input").fill("off");
  await page.keyboard.press("Enter");
  expect((await textLayer(page, "styled"))!.style.outlineWidth).toBe(0);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  expect((await textLayer(page, "styled"))!.style).toMatchObject({ size: 64, align: "center", outlineWidth: 6 });
});

test("the font picker lists fonts in their own font, searches, and changes the font", async ({ page }) => {
  const api = hooks(page);
  await api.addFont("Creepster", CREEPSTER);
  await api.addTextLayer({ text: "spooky", transform: { x: 200, y: 150, scaleX: 1, scaleY: 1, rotation: 0 } });
  await api.selectLayer("spooky");
  await page.keyboard.press("t");
  const anton = await api.readPixels();
  await page.getByTestId("font-button").click();
  const rows = page.getByTestId("font-row");
  await expect(rows).toHaveText(["Anton", "Creepster"]);
  expect(await rows.nth(1).evaluate((el) => getComputedStyle(el).fontFamily)).toContain("Creepster");
  await page.getByTestId("font-search").fill("creep");
  await expect(rows).toHaveText(["Creepster"]);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("font-list")).toHaveCount(0);
  await expect(page.getByTestId("font-button")).toHaveText("Creepster");
  const l = (await textLayer(page, "spooky"))!;
  expect(l.style.font).toBe("Creepster");
  expect(await api.readPixels()).not.toEqual(anton);
  await expect(page.getByTestId("missing-font")).toHaveCount(0);
});

test("a missing font is reported, and the text is shown in Anton", async ({ page }) => {
  const api = hooks(page);
  await api.listFont("Not An Installed Font");
  await page.keyboard.press("t");
  await page.getByTestId("font-button").click();
  await page.getByTestId("font-search").fill("installed");
  await page.keyboard.press("Enter");
  await clickDoc(page, 200, 150);
  await page.keyboard.type("fallback");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("status")).toContainText("Not An Installed Font isn't installed, showing Anton");
  await expect(page.getByTestId("missing-font")).toHaveText("Not An Installed Font isn't installed, showing Anton");
  await expect(page.getByTestId("font-button")).toHaveClass(/missing/);
  const l = (await textLayer(page, "fallback"))!;
  expect(l.style.font).toBe("Not An Installed Font");
});

test("the Brush on a text layer paints on a new Paint layer; Eraser and Scissors decline", async ({ page }) => {
  const api = hooks(page);
  await api.addTextLayer({ text: "paint me", transform: { x: 200, y: 150, scaleX: 1, scaleY: 1, rotation: 0 } });
  await api.selectLayer("paint me");
  await api.replayStroke({ tool: "brush", points: [{ x: 150, y: 150 }, { x: 250, y: 150 }] });
  expect(await api.layerNames()).toEqual(["photo", "paint me", "Paint"]);
  expect((await textLayer(page, "paint me"))!.text).toBe("paint me");

  await api.selectLayer("paint me");
  await api.replayStroke({ tool: "eraser", points: [{ x: 150, y: 150 }, { x: 250, y: 150 }] });
  await expect(page.getByTestId("status")).toContainText("The Eraser doesn't work on text layers yet");

  await page.keyboard.press("s");
  await clickDoc(page, 200, 150);
  await expect(page.getByTestId("status")).toContainText("Scissors don't work on text layers yet");
  expect(await api.layer("paint me")).not.toHaveProperty("cutout");
});

test("adjustments and filters work on text layers", async ({ page }) => {
  const api = hooks(page);
  await api.addTextLayer({ text: "HUE", style: { fill: "#ff0000", size: 120 }, transform: { x: 200, y: 150, scaleX: 1, scaleY: 1, rotation: 0 } });
  await api.selectLayer("HUE");
  const before = await api.readPixels();
  await page.getByTestId("hue-value").click();
  await page.getByTestId("hue-value-input").fill("120");
  await page.keyboard.press("Enter");
  const after = await api.readPixels();
  // The red text turns green; the background stays as it was.
  const count = (img: typeof before, pick: (r: number, g: number, b: number) => boolean) => {
    let n = 0;
    for (let i = 0; i < img.data.length; i += 4) if (pick(img.data[i]!, img.data[i + 1]!, img.data[i + 2]!)) n++;
    return n;
  };
  const reddish = (r: number, g: number, b: number) => r > 150 && r > g + 80 && r > b + 80;
  const greenish = (r: number, g: number, b: number) => g > 100 && g > r + 50 && g > b + 30;
  expect(count(before, reddish)).toBeGreaterThan(500);
  expect(count(after, reddish)).toBe(0);
  expect(count(after, greenish)).toBeGreaterThan(500);
});

test("text renders the same every time (golden, Anton)", async ({ page }) => {
  const api = hooks(page);
  await api.addTextLayer({ text: "TOP TEXT", boxWidth: 380, anchor: "top", style: { size: 56, outlineWidth: 6 }, transform: { x: 200, y: 50, scaleX: 1, scaleY: 1, rotation: 0 } });
  await api.addTextLayer({ text: "bottom text\nleft, red", style: { size: 30, fill: "#ff3030", outline: "#ffffff", outlineWidth: 3, align: "left" }, transform: { x: 150, y: 220, scaleX: 1, scaleY: 1, rotation: -0.2 } });
  // Glyph edges are smoothed a little differently on different CPUs (CI's machine differed
  // in ~0.8% of pixels, all on letter edges). A wrong font, size or place changes far more.
  expect(await toPng(page, await api.readPixels())).toMatchSnapshot("text.png", { maxDiffPixelRatio: 0.03 });
});

test("a font that takes a while to load shows Loading font…, then the text", async ({ browser }) => {
  const page = await browser.newPage();
  // Hold back the bundled font's files so loading is slow.
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route(/anton-.*\.woff2?$/, async (route) => {
    await held;
    await route.continue();
  });
  await openApp(page, { waitUntil: "domcontentloaded" });
  const api = hooks(page);
  await api.newDocument(W, H);
  await api.addRawLayer(solid(W, H, [50, 80, 130, 255]), { name: "photo" });
  await page.keyboard.press("t");
  await clickDoc(page, 200, 150);
  await expect(page.getByTestId("status")).toContainText("Loading font…");
  await page.keyboard.type("slow");
  release();
  await expect(page.getByTestId("status")).not.toContainText("Loading font…");
  await page.keyboard.press("Escape");
  await expect.poll(() => api.layerNames()).toEqual(["photo", "slow"]);
  await page.close();
});

test("opening a text and leaving it unchanged keeps it as it was, with no undo step", async ({ page }) => {
  const api = hooks(page);
  await api.addTextLayer({ text: "same", transform: { x: 200, y: 150, scaleX: 1, scaleY: 1, rotation: 0 } });
  const before = await api.readPixels();
  const depth = await api.undoDepth();
  await page.keyboard.press("t");
  await clickDoc(page, 200, 150);
  await expect(page.getByTestId("text-editor")).toHaveValue("same");
  await page.keyboard.press("Escape");
  await page.keyboard.press("v");
  await page.mouse.dblclick(...(await pagePoint(page, 200, 150)));
  await page.keyboard.type("x");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Escape");
  expect(await api.undoDepth()).toBe(depth);
  expect(await api.readPixels()).toEqual(before);
});

test("the font list's refresh button reads the installed fonts again", async ({ page }) => {
  const api = hooks(page);
  await page.keyboard.press("t");
  await page.getByTestId("font-button").click();
  await expect(page.getByTestId("font-row")).toHaveText(["Anton"]);
  await expect.poll(() => api.fontReads()).toBeGreaterThan(0);
  // A font installed while the list is open (the browser build's stand-in).
  await api.listFont("Creepster", false);
  const reads = await api.fontReads();
  await page.getByTestId("font-refresh").click();
  await expect.poll(() => api.fontReads()).toBeGreaterThan(reads);
  await expect(page.getByTestId("font-row")).toHaveText(["Anton", "Creepster"]);
});

test("a font installed while the app is open is loaded from its file and drawn", async ({ page }) => {
  const api = hooks(page);
  // Listed by the OS, but unknown to the window until it loads the file itself.
  await api.installFontWhileOpen("Creepster", CREEPSTER);
  await api.addTextLayer({ text: "drip", transform: { x: 200, y: 150, scaleX: 1, scaleY: 1, rotation: 0 } });
  await api.selectLayer("drip");
  const anton = await api.readPixels();
  await page.keyboard.press("t");
  await page.getByTestId("font-button").click();
  await page.getByTestId("font-search").fill("creep");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await textLayer(page, "drip"))?.style.font).toBe("Creepster");
  await expect(page.getByTestId("missing-font")).toHaveCount(0);
  await expect(page.getByTestId("status")).not.toContainText("isn't installed");
  expect(await api.readPixels()).not.toEqual(anton);
});

test("picking fonts quickly while one is still loading keeps the last pick", async ({ page }) => {
  const api = hooks(page);
  await api.installFontWhileOpen("Creepster", CREEPSTER);
  await api.addTextLayer({ text: "drip", transform: { x: 200, y: 150, scaleX: 1, scaleY: 1, rotation: 0 } });
  await api.selectLayer("drip");
  // Creepster has to load from its file; Anton is ready at once and lands first.
  await api.pickFonts(["Creepster", "Anton"]);
  expect((await textLayer(page, "drip"))?.style.font).toBe("Anton");
  // And the other way round: the font still loading is the last pick, so it wins.
  await api.pickFonts(["Impact", "Creepster"]);
  await expect.poll(async () => (await textLayer(page, "drip"))?.style.font).toBe("Creepster");
});

test("Ctrl+0 and Ctrl+1 change the view while text is edited, and leave the text alone (#84)", async ({ page }) => {
  await page.keyboard.press("t");
  await clickDoc(page, 200, 100);
  const editor = page.getByTestId("text-editor");
  await expect(editor).toBeFocused();
  await page.keyboard.type("Long caption");
  await page.keyboard.press("Control+1");
  await expect(page.getByTestId("zoom-value")).toHaveText("100%");
  await page.keyboard.press("Control+0");
  const fit = (await hooks(page).view()).zoom;
  expect(fit).not.toBeCloseTo(1);
  await page.getByTestId("zoom-fit").click();
  expect((await hooks(page).view()).zoom).toBeCloseTo(fit);
  // Still editing, and the keys typed nothing.
  await editor.focus();
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue("Long caption");
  await page.keyboard.type("!");
  await page.keyboard.press("Escape");
  expect((await textLayer(page, "Long caption!"))?.text).toBe("Long caption!");
});

test("text too large to draw is refused: the last drawing stays and the status bar says why (#79)", async ({ page }) => {
  const api = hooks(page);
  await page.keyboard.press("t");
  // Set the font size for new text before starting it.
  await page.getByTestId("text-size").click();
  await page.getByTestId("text-size-input").fill("1000");
  await page.keyboard.press("Enter");
  await clickDoc(page, 200, 100);
  const editor = page.getByTestId("text-editor");
  await expect(editor).toBeFocused();
  await page.keyboard.type("OK");
  // Every letter wider than the canvas goes on its own line: far taller than any image can be.
  await editor.fill("OK" + "W".repeat(1000));
  await expect(page.getByTestId("status")).toContainText("too large to draw");
  await expect(editor).toHaveValue("OK");
  // Typing more still works, and ending keeps the last text that fit.
  await page.keyboard.type("!");
  await page.keyboard.press("Escape");
  expect((await textLayer(page, "OK!"))?.text).toBe("OK!");
  expect(await api.undoLabel()).toBe("Add text");
});

test("a font size too large for the selected text is refused, and the text stays as it was (#79)", async ({ page }) => {
  const api = hooks(page);
  await api.addTextLayer({ text: "W".repeat(400), maxWidth: 380, transform: { x: 200, y: 150, scaleX: 1, scaleY: 1, rotation: 0 }, name: "wall" });
  await api.selectLayer("wall");
  const depth = await api.undoDepth();
  await page.keyboard.press("t");
  await page.getByTestId("text-size").click();
  await page.getByTestId("text-size-input").fill("1000");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("status")).toContainText("too large to draw");
  expect((await textLayer(page, "wall"))!.style.size).toBe(64);
  expect(await api.undoDepth()).toBe(depth);
});

test("an edit draws into one image, however much is typed or dragged (#73)", async ({ page }) => {
  const api = hooks(page);
  const made = async () => (await api.imageCounts()).created;
  // A new text: one image when it starts, none per keystroke.
  let start = await made();
  await page.keyboard.press("t");
  await clickDoc(page, 200, 100);
  await expect(page.getByTestId("text-editor")).toBeFocused();
  await page.keyboard.type("one two three");
  await page.keyboard.press("Escape");
  expect(await api.layerNames()).toEqual(["photo", "one two three"]);
  expect((await made()) - start).toBe(1);
  // Editing it again: one image on the first change, then the same one.
  start = await made();
  await page.keyboard.press("v");
  const layer = (await textLayer(page, "one two three"))!;
  await page.mouse.dblclick(...(await pagePoint(page, layer.transform.x, layer.transform.y)));
  await expect(page.getByTestId("text-editor")).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.type(" four");
  await page.keyboard.press("Escape");
  expect(await api.layerNames()).toEqual(["photo", "one two three four"]);
  expect((await made()) - start).toBe(1);
  // A corner drag that resizes it many times: one image for the whole drag.
  start = await made();
  await page.keyboard.press("v");
  const handle = (await page.getByTestId("handle-se").boundingBox())!;
  await page.mouse.move(handle.x + 5, handle.y + 5);
  await page.mouse.down();
  await page.mouse.move(handle.x + 40, handle.y + 30, { steps: 8 });
  await page.mouse.up();
  expect(await api.undoLabel()).toBe("Resize text");
  expect((await made()) - start).toBe(1);
  // Undo and redo still show each version (the leak check runs after the test too).
  const resized = (await textLayer(page, "one two three four"))!;
  await page.keyboard.press("Control+z");
  expect((await textLayer(page, "one two three four"))!.width).toBeLessThan(resized.width);
  await page.keyboard.press("Control+y");
  expect((await textLayer(page, "one two three four"))!.width).toBe(resized.width);
});

test("a JPEG-ified text shows what was typed, not the JPEG of an earlier keystroke (#73)", async ({ page }) => {
  const api = hooks(page);
  await api.addTextLayer({ text: "A", name: "jpeg text", transform: { x: 200, y: 150, scaleX: 1, scaleY: 1, rotation: 0 } });
  await api.selectLayer("jpeg text");
  await page.getByTestId("jpeg-value").click();
  await page.getByTestId("jpeg-value-input").fill("80");
  await page.keyboard.press("Enter");
  await page.keyboard.press("v");
  await page.mouse.dblclick(...(await pagePoint(page, 200, 150)));
  await expect(page.getByTestId("text-editor")).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.type("B");
  // A JPEG of "AB" gets made while editing…
  await api.jpegSettled();
  await page.keyboard.type("CDEF");
  await page.keyboard.press("Escape");
  await api.jpegSettled();
  // …and the finished "ABCDEF" gets its own, not that one.
  const layer = (await textLayer(page, "jpeg text"))!;
  expect(layer.text).toBe("ABCDEF");
  const jpeg = await api.jpegPixels("jpeg text");
  expect(jpeg).not.toBeNull();
  expect(jpeg!.width).toBe(layer.width);
  expect(jpeg!.height).toBe(layer.height);
});

test("an edit waiting for its font keeps its image until it commits (#73)", async ({ browser }) => {
  const page = await browser.newPage();
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route(/anton-.*\.woff2?$/, async (route) => {
    await held;
    await route.continue();
  });
  await openApp(page, { waitUntil: "domcontentloaded" });
  const api = hooks(page);
  await api.newDocument(W, H);
  await api.addRawLayer(solid(W, H, [50, 80, 130, 255]), { name: "photo" });
  await page.keyboard.press("t");
  await clickDoc(page, 200, 100);
  await page.keyboard.type("first");
  // Ends while the font still loads: the edit waits to commit…
  await page.keyboard.press("Escape");
  // …and a second edit starts and ends meanwhile.
  await clickDoc(page, 200, 220);
  await page.keyboard.type("second");
  await page.keyboard.press("Escape");
  // Both edits' images are held while they wait: none counts as a leak, none is freed.
  expect((await api.checkImages()).unreferenced).toEqual([]);
  release();
  // Both land, in either stacking order.
  await expect.poll(async () => [...(await api.layerNames())].sort()).toEqual(["first", "photo", "second"]);
  expect(await api.checkImages()).toEqual({ unreferenced: [], missing: [] });
  await page.close();
});

test("a long text pasted near the bottom doesn't scroll the canvas area, and Ctrl+0 shows the whole picture (#84)", async ({ page }) => {
  await page.keyboard.press("t");
  await clickDoc(page, 200, 280);
  const editor = page.getByTestId("text-editor");
  await expect(editor).toBeFocused();
  const long = Array.from({ length: 20 }, (_, i) => `line ${i} of a long caption`).join("\n");
  // Inserted in one go, as a paste is.
  await page.keyboard.insertText(long);
  await page.keyboard.type("!");
  await expect.poll(() => editor.inputValue()).toContain("caption!");
  const scrolled = () =>
    page.evaluate(() => {
      const v = document.querySelector(".viewport")!;
      return [v.scrollLeft, v.scrollTop];
    });
  expect(await scrolled()).toEqual([0, 0]);
  await page.keyboard.press("Control+0");
  expect(await scrolled()).toEqual([0, 0]);
  // The picture is fitted in the canvas area: its middle is the canvas area's middle.
  const box = (await page.getByTestId("canvas").boundingBox())!;
  const view = await hooks(page).view();
  expect(view.offsetX + (W / 2) * view.zoom).toBeCloseTo(box.width / 2, 0);
  expect(view.offsetY + (H / 2) * view.zoom).toBeCloseTo(box.height / 2, 0);
});
