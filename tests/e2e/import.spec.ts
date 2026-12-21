import { type Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { dropFiles, hooks, openApp, openWithDialog, pngFile, solid } from "./helpers/fixtures";

const status = (page: Page) => page.getByTestId("status");

test.beforeEach(async ({ page }) => openApp(page));

test("empty app shows the drop hint", async ({ page }) => {
  await expect(page.getByTestId("empty-hint")).toBeVisible();
  await expect(status(page)).toContainText("No image");
});

test("Ctrl+O adds files to the Files panel and places only the first into an empty canvas", async ({ page }) => {
  await openWithDialog(page, [await pngFile(page, "cat.png", 320, 200), await pngFile(page, "dog.png", 50, 40)]);
  await expect(page.getByTestId("file-item")).toHaveCount(2);
  await expect(status(page)).toHaveAttribute("data-layers", "1");
  await expect(page.getByTestId("doc-size")).toHaveText("320 × 200");
  await expect(page.getByTestId("empty-hint")).toBeHidden();
  expect(await hooks(page).layerNames()).toEqual(["cat"]);
  expect(await hooks(page).fileNames()).toEqual(["cat", "dog"]);

  // Later imports only add files; the canvas keeps its size.
  await openWithDialog(page, [await pngFile(page, "big.png", 800, 600)]);
  await expect(page.getByTestId("file-item")).toHaveCount(3);
  await expect(status(page)).toHaveAttribute("data-layers", "1");
  await expect(page.getByTestId("doc-size")).toHaveText("320 × 200");
});

test("double-clicking a file places it as a layer and selects it; files can be placed again", async ({ page }) => {
  await openWithDialog(page, [await pngFile(page, "bg.png", 300, 200), await pngFile(page, "sticker.png", 40, 40)]);
  await page.getByTestId("file-item").nth(1).dblclick();
  await page.getByTestId("file-item").nth(1).dblclick();
  expect(await hooks(page).layerNames()).toEqual(["bg", "sticker", "sticker"]);
  expect(await hooks(page).selectedName()).toBe("sticker");
  expect((await hooks(page).layer("sticker"))?.transform).toMatchObject({ x: 150, y: 100 });
});

test("imported pixels reach the canvas", async ({ page }) => {
  await openWithDialog(page, [await pngFile(page, "red.png", 10, 10, solid(10, 10, [255, 0, 0, 255]))]);
  await expect(status(page)).toHaveAttribute("data-layers", "1");
  const px = await hooks(page).readPixels();
  expect([px.width, px.height]).toEqual([10, 10]);
  expect(px.data.slice(0, 4)).toEqual([255, 0, 0, 255]);
});

test("files dropped from Explorer onto the canvas are placed where they land", async ({ page }) => {
  await openWithDialog(page, [await pngFile(page, "bg.png", 400, 300)]);
  await page.getByTestId("zoom-100").click();
  const view = await hooks(page).view();
  // Drop at canvas point (offset + 100, offset + 50) = document point (100, 50) at 100%.
  await dropFiles(page, "viewport", [await pngFile(page, "a.png", 20, 20), await pngFile(page, "b.png", 20, 20)], {
    x: view.offsetX + 100,
    y: view.offsetY + 50,
  });
  await expect(status(page)).toHaveAttribute("data-layers", "3");
  expect((await hooks(page).layer("a"))?.transform).toMatchObject({ x: 100, y: 50 });
  expect(await hooks(page).fileNames()).toEqual(["bg", "a", "b"]);
  await expect(page.getByTestId("drop-overlay")).toBeHidden();
});

test("files dropped on the Files panel are only added to the panel", async ({ page }) => {
  await openWithDialog(page, [await pngFile(page, "bg.png", 100, 100)]);
  await dropFiles(page, "files-panel", [await pngFile(page, "x.png", 10, 10)]);
  await expect(page.getByTestId("file-item")).toHaveCount(2);
  await expect(status(page)).toHaveAttribute("data-layers", "1");
});

test("dropping into an empty canvas makes the first file the canvas", async ({ page }) => {
  await dropFiles(page, "viewport", [await pngFile(page, "one.png", 64, 48), await pngFile(page, "two.png", 64, 48)]);
  await expect(status(page)).toHaveAttribute("data-layers", "2");
  await expect(page.getByTestId("doc-size")).toHaveText("64 × 48");
  // The second file is centred on the new canvas too, not dropped at its corner.
  expect((await hooks(page).layer("two"))?.transform).toMatchObject({ x: 32, y: 24 });
});

test("files dropped outside the canvas and Files panel still go to the Files panel", async ({ page }) => {
  await openWithDialog(page, [await pngFile(page, "bg.png", 100, 100)]);
  for (const target of ["toolbar", "status"]) {
    await dropFiles(page, target, [await pngFile(page, `${target}.png`, 10, 10)]);
  }
  await expect(page.getByTestId("file-item")).toHaveCount(3);
  await expect(status(page)).toHaveAttribute("data-layers", "1");
  await expect(page.getByTestId("files-panel")).toBeVisible(); // the page did not navigate away
});

test("files dropped on the Layers panel are placed as layers, centred", async ({ page }) => {
  await openWithDialog(page, [await pngFile(page, "bg.png", 400, 300)]);
  await dropFiles(page, "layers-panel", [await pngFile(page, "a.png", 20, 20)]);
  await expect(status(page)).toHaveAttribute("data-layers", "2");
  expect(await hooks(page).fileNames()).toEqual(["bg", "a"]);
  expect((await hooks(page).layer("a"))?.transform).toMatchObject({ x: 200, y: 150 });
  await expect(page.getByTestId("layers-panel")).not.toHaveClass(/dropping/);
});

test("a desktop drag over the Layers panel highlights it until it leaves", async ({ page }) => {
  await openWithDialog(page, [await pngFile(page, "bg.png", 100, 100)]);
  const fire = (type: string, testId: string, related?: string) =>
    page.evaluate(
      ({ type, testId, related }) => {
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array(4)], "x.png", { type: "image/png" }));
        const relatedTarget = related ? document.querySelector(`[data-testid="${related}"]`) : null;
        document.querySelector(`[data-testid="${testId}"]`)!.dispatchEvent(
          new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, relatedTarget }),
        );
      },
      { type, testId, related },
    );
  await fire("dragover", "layers-panel");
  await expect(page.getByTestId("layers-panel")).toHaveClass(/dropping/);
  await fire("dragleave", "layers-panel", "toolbar");
  await expect(page.getByTestId("layers-panel")).not.toHaveClass(/dropping/);
});

test("non-image and broken files are reported, the rest still import", async ({ page }) => {
  await dropFiles(page, "files-panel", [
    { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") },
    { name: "broken.png", mimeType: "image/png", buffer: Buffer.from("not a png") },
    await pngFile(page, "ok.png", 20, 20),
  ]);
  await expect(status(page)).toHaveAttribute("data-layers", "1");
  await expect(status(page)).toContainText("Couldn't open: notes.txt, broken.png");
});

test("undo removes a multi-file placement as one step; Ctrl+Y and Ctrl+Shift+Z redo", async ({ page }) => {
  await openWithDialog(page, [await pngFile(page, "bg.png", 100, 80)]);
  await dropFiles(page, "viewport", [await pngFile(page, "a.png", 10, 10), await pngFile(page, "b.png", 10, 10)]);
  await expect(status(page)).toHaveAttribute("data-layers", "3");
  await expect(status(page)).toContainText("Ctrl+Z: undo place 2 images");

  await page.keyboard.press("Control+z");
  await expect(status(page)).toHaveAttribute("data-layers", "1");
  await page.keyboard.press("Control+y");
  await expect(status(page)).toHaveAttribute("data-layers", "3");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("empty-hint")).toBeVisible();
  await page.keyboard.press("Control+Shift+z");
  await expect(page.getByTestId("doc-size")).toHaveText("100 × 80");
  // Files stay in the panel through undo.
  await expect(page.getByTestId("file-item")).toHaveCount(3);
});
