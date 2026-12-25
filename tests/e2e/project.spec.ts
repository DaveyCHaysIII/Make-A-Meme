/** Project files (M8, #124, ADR 10): save a .meme, open it again, and never lose work silently. */
import { readFileSync } from "node:fs";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import type { Download, Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { gradient, hooks, openApp, openWithDialog, dropFiles, pngFile, rings, toPng, type UploadFile } from "./helpers/fixtures";
import { loop, wave } from "./helpers/strokes";

test.beforeEach(async ({ page }) => openApp(page));

const at = (x: number, y: number, scale = 1, rotation = 0) => ({ x, y, scaleX: scale, scaleY: scale, rotation });

/** A document with one of everything a project keeps. */
async function buildEverything(page: Page): Promise<void> {
  const api = hooks(page);
  await api.newDocument(160, 120);
  await api.addRawLayer(gradient(120, 90), {
    name: "photo",
    transform: at(70, 60, 1.1, 0.2),
    adjust: { brightness: 0.1, contrast: 0.2, saturation: 1.3, hue: 20, bw: false },
    cutout: { regions: [{ mode: "add", points: [{ x: 5, y: 5 }, { x: 110, y: 10 }, { x: 100, y: 85 }, { x: 10, y: 80 }] }], feather: 3, invert: false },
  });
  await api.addRawLayer(rings(60), { name: "rings", opacity: 0.7, blendMode: "screen", transform: at(110, 50, 1, -0.4) });
  await api.selectLayer("rings");
  await api.replayStroke({ tool: "brush", points: wave(5, 55, 30, 10), settings: { size: 8, hardness: 0.7, opacity: 0.9 }, color: "#20c040" });
  await api.selectLayer("photo");
  await api.replayStroke({ tool: "eraser", points: loop(50, 45, 15), settings: { size: 10, hardness: 0.5, opacity: 1 } });
  await api.addTextLayer({ text: "SAVE ME", style: { size: 28 }, transform: at(80, 100) });
}

async function saveProject(page: Page, name: string): Promise<Download> {
  await hooks(page).answerNextSave(name);
  const download = page.waitForEvent("download");
  await page.keyboard.press("Control+Shift+s");
  return download;
}

async function asUpload(download: Download, name = download.suggestedFilename()): Promise<UploadFile> {
  return { name, mimeType: "application/zip", buffer: readFileSync((await download.path())!) };
}

async function openProject(page: Page, file: UploadFile): Promise<void> {
  await openWithDialog(page, [file]);
  await expect(page.getByTestId("status")).toContainText(`Opened ${file.name.replace(/\.meme$/, "")}`);
}

function maxDiff(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let max = 0;
  for (let i = 0; i < a.length; i++) max = Math.max(max, Math.abs(a[i]! - b[i]!));
  return max;
}

test("a saved project opens again as it was, after the app is closed", async ({ page }) => {
  const api = hooks(page);
  await buildEverything(page);
  // An image in the Files panel that isn't placed yet comes back too.
  await openWithDialog(page, [await pngFile(page, "spare.png", 30, 20)]);
  await expect.poll(() => api.fileNames()).toEqual(["spare"]);
  const before = await api.readOutput();
  const layersBefore = await api.layerNames();

  const file = await asUpload(await saveProject(page, "trip.meme"));
  expect(file.name).toBe("trip.meme");
  await expect(page.getByTestId("status")).toContainText("Saved the project trip.meme");

  // The zip holds data and only the pictures that can't be data.
  const entries = Object.keys(unzipSync(file.buffer)).sort();
  expect(entries).toEqual(["images/1.png", "images/2.png", "images/3.png", "masks/1.png", "project.json"]);
  const json = JSON.parse(strFromU8(unzipSync(file.buffer)["project.json"]!));
  expect(json.format).toBe(1);
  expect(json.layers.find((l: { kind: string }) => l.kind === "text")).toMatchObject({ text: "SAVE ME" });

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-ready", "true");
  await openProject(page, file);
  expect(await api.layerNames()).toEqual(layersBefore);
  expect(await api.fileNames()).toEqual(["spare"]);
  const after = await api.readOutput();
  expect(after.width).toBe(before.width);
  // PNG stores straight alpha, so paint at low alpha can round by a step.
  expect(maxDiff(after.data, before.data)).toBeLessThanOrEqual(2);
  // Opening isn't an edit: nothing to undo, nothing unsaved.
  expect(await api.undoDepth()).toBe(0);
  await expect(page).toHaveTitle(/^trip - Make-A-Meme/);
});

test("the title bar shows the project name, with • while changes aren't saved", async ({ page }) => {
  const api = hooks(page);
  await expect(page).toHaveTitle(/^Make-A-Meme/);
  await api.newDocument(80, 60);
  await api.addRawLayer(gradient(40, 30), { name: "a" });
  await expect(page).toHaveTitle(/^• Untitled - Make-A-Meme/);
  await saveProject(page, "named.meme");
  await expect(page).toHaveTitle(/^named - Make-A-Meme/);
  await api.addRawLayer(gradient(20, 20), { name: "b" });
  await expect(page).toHaveTitle(/^• named - Make-A-Meme/);
  // Undoing back to what was saved is saved again.
  await page.keyboard.press("Control+z");
  await expect(page).toHaveTitle(/^named - Make-A-Meme/);
  // Saving again saves over the same file, without asking for a name.
  await api.addRawLayer(gradient(20, 20), { name: "c" });
  const again = await saveProject(page, "ignored.meme");
  expect(again.suggestedFilename()).toBe("named.meme");
  await expect(page).toHaveTitle(/^named - Make-A-Meme/);
});

test("the Save project button saves, and cancelling the dialog saves nothing", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(80, 60);
  await api.addRawLayer(gradient(40, 30), { name: "a" });
  await api.answerNextSave(null);
  let downloads = 0;
  page.on("download", () => downloads++);
  await page.getByTestId("save-project").click();
  await page.waitForTimeout(300);
  expect(downloads).toBe(0);
  await expect(page).toHaveTitle(/^• Untitled/);
  await api.answerNextSave("button.meme");
  const download = page.waitForEvent("download");
  await page.getByTestId("save-project").click();
  expect((await download).suggestedFilename()).toBe("button.meme");
});

test("Ctrl+N with unsaved changes asks first: Cancel keeps everything, Don't save goes on", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(80, 60);
  await api.addRawLayer(gradient(40, 30), { name: "keep me" });
  await page.keyboard.press("Control+n");
  await page.getByTestId("new-canvas-create").click();
  const prompt = page.getByTestId("prompt");
  await expect(prompt).toContainText("Save the project first?");
  await page.getByTestId("prompt-cancel").click();
  await expect(prompt).toBeHidden();
  expect(await api.layerNames()).toEqual(["keep me"]);

  await page.getByTestId("new-canvas-create").click();
  await page.getByTestId("prompt-discard").click();
  await expect.poll(() => api.layerNames()).toEqual(["Blank canvas"]);
  await expect(page).toHaveTitle(/^• Untitled/);
});

test("Save in the prompt saves first, then goes on", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(80, 60);
  await api.addRawLayer(gradient(40, 30), { name: "keep me" });
  await page.keyboard.press("Control+n");
  await page.getByTestId("new-canvas-create").click();
  await api.answerNextSave("first.meme");
  const download = page.waitForEvent("download");
  await page.getByTestId("prompt-save").click();
  expect((await download).suggestedFilename()).toBe("first.meme");
  await expect.poll(() => api.layerNames()).toEqual(["Blank canvas"]);
  // A new canvas is a new, untitled project.
  await expect(page).toHaveTitle(/^• Untitled/);
});

test("opening a project with unsaved changes asks first", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(80, 60);
  await api.addRawLayer(gradient(40, 30), { name: "saved" });
  const file = await asUpload(await saveProject(page, "other.meme"));
  await api.addRawLayer(gradient(20, 20), { name: "unsaved" });
  // Opened by dropping it: the same question as Ctrl+O. (Two file dialogs in quick succession,
  // after a download, sometimes never reach Playwright in the browser build; the desktop app
  // uses the system dialog. Ctrl+O on a project is covered by the tests above and below.)
  await dropFiles(page, "viewport", [file]);
  await expect(page.getByTestId("prompt")).toBeVisible();
  // Focus away from the question's buttons: Escape still cancels it.
  await page.mouse.click(5, 5);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("prompt")).toBeHidden();
  expect(await api.layerNames()).toEqual(["saved", "unsaved"]);
  await dropFiles(page, "viewport", [file]);
  await page.getByTestId("prompt-discard").click();
  await expect.poll(() => api.layerNames()).toEqual(["saved"]);
});

test("a project dropped on the window opens", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(80, 60);
  await api.addRawLayer(gradient(40, 30), { name: "dropped" });
  const file = await asUpload(await saveProject(page, "drop.meme"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-ready", "true");
  await dropFiles(page, "viewport", [file]);
  await expect.poll(() => api.layerNames()).toEqual(["dropped"]);
  expect(await api.fileNames()).toEqual([]);
});

test("a damaged file says so and changes nothing", async ({ page }) => {
  const api = hooks(page);
  await api.newDocument(80, 60);
  await api.addRawLayer(gradient(40, 30), { name: "untouched" });
  await saveProject(page, "here.meme");
  await openWithDialog(page, [{ name: "broken.meme", mimeType: "application/zip", buffer: Buffer.from("not a zip at all") }]);
  await expect(page.getByTestId("status")).toContainText("Couldn't open broken.meme");
  expect(await api.layerNames()).toEqual(["untouched"]);
  await expect(page).toHaveTitle(/^here - /);
});

test("a picture missing from the file becomes an empty layer, named in a message", async ({ page }) => {
  const api = hooks(page);
  const project = {
    format: 1,
    canvas: { width: 40, height: 30 },
    layers: [{ kind: "image", name: "gone", image: "images/9.png", width: 20, height: 10, transform: at(20, 15) }],
  };
  const buffer = Buffer.from(zipSync({ "project.json": strToU8(JSON.stringify(project)) }));
  await openWithDialog(page, [{ name: "holey.meme", mimeType: "application/zip", buffer }]);
  await expect(page.getByTestId("status")).toContainText("1 picture is missing from the file: images/9.png");
  expect(await api.layerNames()).toEqual(["gone"]);
  expect((await api.layer("gone"))).toMatchObject({ width: 20, height: 10 });
  const out = await api.readOutput();
  expect(Math.max(...out.data)).toBe(0);
});

test("a project from a newer version warns before it opens, and keeps what it can't show", async ({ page }) => {
  const api = hooks(page);
  const project = {
    format: 2,
    futureThing: { keep: true },
    canvas: { width: 40, height: 30 },
    layers: [{ kind: "text", name: "hello", text: "HI", transform: at(20, 15), glow: 3 }],
  };
  const buffer = Buffer.from(zipSync({ "project.json": strToU8(JSON.stringify(project)) }));
  await openWithDialog(page, [{ name: "future.meme", mimeType: "application/zip", buffer }]);
  await expect(page.getByTestId("prompt")).toContainText("newer");
  await page.getByTestId("prompt-open").click();
  await expect.poll(() => api.layerNames()).toEqual(["hello"]);
  const saved = await saveProject(page, "x.meme");
  const json = JSON.parse(strFromU8(unzipSync(readFileSync((await saved.path())!))["project.json"]!));
  expect(json.futureThing).toEqual({ keep: true });
  expect(json.layers[0].glow).toBe(3);
  expect(json.format).toBe(1);
});

test("the version 1 sample project opens and looks as it always has", async ({ page }) => {
  const buffer = readFileSync(new URL("./fixtures/sample-v1.meme", import.meta.url));
  await openProject(page, { name: "sample-v1.meme", mimeType: "application/zip", buffer });
  expect(await toPng(page, await hooks(page).readOutput())).toMatchSnapshot("sample-v1.png", { maxDiffPixelRatio: 0.03 });
});

test("an Eraser mask that doesn't fit its layer is dropped, and its pixels freed", async ({ page }) => {
  const api = hooks(page);
  const project = {
    format: 1,
    canvas: { width: 40, height: 30 },
    layers: [{ kind: "image", name: "odd", image: "images/1.png", mask: "masks/1.png", width: 20, height: 10, transform: at(20, 15) }],
  };
  const buffer = Buffer.from(
    zipSync({
      "project.json": strToU8(JSON.stringify(project)),
      "images/1.png": await toPng(page, gradient(20, 10)),
      "masks/1.png": await toPng(page, gradient(7, 7)),
    }),
  );
  await openProject(page, { name: "odd.meme", mimeType: "application/zip", buffer });
  expect(await api.layerNames()).toEqual(["odd"]);
  // The after-each leak check fails if the mask's pixels are still held.
  expect((await api.checkImages()).unreferenced).toEqual([]);
});
