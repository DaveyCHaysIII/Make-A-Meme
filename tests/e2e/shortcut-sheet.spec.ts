import { expect, test } from "@playwright/test";
import { hooks, openApp, solid } from "./helpers/fixtures";

test.beforeEach(async ({ page }) => {
  await openApp(page);
  await hooks(page).newDocument(400, 300);
  await hooks(page).addRawLayer(solid(400, 300, [50, 80, 130, 255]), { name: "photo" });
});

const sheet = (page: import("@playwright/test").Page) => page.getByTestId("shortcut-sheet");

test("? opens the shortcut sheet with every tool key and shortcut; Escape closes it", async ({ page }) => {
  await page.keyboard.press("?");
  await expect(sheet(page)).toBeVisible();
  for (const text of ["Move", "Scissors", "Brush", "Eraser", "Text", "Eyedropper", "Fit to window", "Ctrl+0", "Ctrl+1", "Ctrl+S", "Show this list of shortcuts"]) {
    await expect(sheet(page)).toContainText(text);
  }
  // Crop isn't here yet, so it isn't listed.
  await expect(sheet(page)).not.toContainText("Crop");
  // Keys only close the sheet while it's open: B doesn't switch tools behind it.
  await page.keyboard.press("b");
  await expect(page.getByTestId("tool-move")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  expect(await hooks(page).layerNames()).toEqual(["photo"]);
});

test("F1 and the status bar's Shortcuts button open it; F1, the Close button and a click outside close it", async ({ page }) => {
  await page.keyboard.press("F1");
  await expect(sheet(page)).toBeVisible();
  await page.keyboard.press("F1");
  await expect(sheet(page)).toHaveCount(0);

  await page.getByTestId("shortcuts-button").click();
  await expect(sheet(page)).toBeVisible();
  await page.getByTestId("shortcut-sheet-close").click();
  await expect(sheet(page)).toHaveCount(0);

  await page.getByTestId("shortcuts-button").click();
  await page.mouse.click(5, 300);
  await expect(sheet(page)).toHaveCount(0);
});

test("? typed into a text is just text", async ({ page }) => {
  await page.keyboard.press("t");
  const box = (await page.getByTestId("canvas").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByTestId("text-editor")).toBeFocused();
  await page.keyboard.type("why?");
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByTestId("text-editor")).toHaveValue("why?");
});

test("the sheet fits a small window", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.keyboard.press("?");
  const b = (await sheet(page).boundingBox())!;
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.y).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(1024);
  expect(b.y + b.height).toBeLessThanOrEqual(640);
});
