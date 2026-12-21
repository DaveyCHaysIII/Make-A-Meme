import { type Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { openApp, openWithDialog, pngFile } from "./helpers/fixtures";

/** Tool bar controls that wrap onto extra lines, poke out of the bar, or are cut off. */
async function misfits(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>("[data-testid=toolbar]")!;
    const b = bar.getBoundingClientRect();
    const out: string[] = [];
    for (const el of bar.querySelectorAll<HTMLElement>("button, label")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0) continue;
      const name = el.textContent?.trim() || el.title;
      if (r.height > 34) out.push(`${name}: wraps`);
      if (r.top < b.top || r.bottom > b.bottom || r.left < b.left || r.right > b.right) out.push(`${name}: clipped`);
    }
    if (bar.scrollWidth > bar.clientWidth) out.push("tool bar overflows");
    const opts = document.querySelector<HTMLElement>("[data-testid=tool-options]")!;
    if (opts.scrollWidth > opts.clientWidth) out.push("tool options overflow");
    return out;
  });
}

test.describe("tool bar fits on one line", () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await openWithDialog(page, [await pngFile(page, "photo.png", 200, 150)]);
  });

  // 1280 px is the desktop window's default width and 800 px its minimum (src-tauri/tauri.conf.json).
  for (const width of [1400, 1280, 1100, 960, 800]) {
    for (const tool of ["move", "scissors", "brush", "eraser", "text", "eyedropper"] as const) {
      test(`${tool} options at ${width} px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 700 });
        await page.getByTestId(`tool-${tool}`).click();
        await expect(page.getByTestId(`tool-${tool}`)).toHaveAttribute("aria-pressed", "true");
        expect(await misfits(page)).toEqual([]);
      });
    }
  }

  test("at the default window width, tool buttons keep their names", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 700 });
    await expect(page.getByTestId("tool-scissors").locator(".tool-label")).toBeVisible();
  });

  test("a focused option's focus ring isn't clipped by the options area", async ({ page }) => {
    await page.getByTestId("tool-scissors").click();
    await expect(page.getByTestId("crop-cutout")).toBeVisible();
    // Both boxes from one layout, once the fonts have loaded: measured in two steps, a font
    // arriving in between (on a busy machine) can move one and not the other.
    const { area, btn } = await page.evaluate(async () => {
      await document.fonts.ready;
      const box = (id: string) => document.querySelector(`[data-testid=${id}]`)!.getBoundingClientRect();
      return { area: box("tool-options").toJSON() as DOMRect, btn: box("crop-cutout").toJSON() as DOMRect };
    });
    // Chromium's focus ring is drawn up to 2 px outside the control.
    expect(btn.y - area.y).toBeGreaterThanOrEqual(2);
    expect(area.y + area.height - (btn.y + btn.height)).toBeGreaterThanOrEqual(2);
  });

  test("narrow windows show tool buttons as icons, and each keeps its name as a tooltip", async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 700 });
    const scissors = page.getByTestId("tool-scissors");
    await expect(scissors.locator(".tool-label")).toBeHidden();
    await expect(scissors).toHaveAttribute("title", "Scissors (S)");
    await page.setViewportSize({ width: 1400, height: 700 });
    await expect(scissors.locator(".tool-label")).toBeVisible();
  });
});
