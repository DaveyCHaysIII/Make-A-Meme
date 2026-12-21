import { type Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { hooks, openApp, solid } from "./helpers/fixtures";

/**
 * Properties controls that wrap, stick out of the panel, or are cut off (#89). The panel
 * must not scroll sideways, every control must sit inside it on one line, and the Blend
 * menu must be wide enough for its longest mode.
 */
async function misfits(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    await document.fonts.ready;
    const panel = document.querySelector<HTMLElement>(
      "[data-testid=properties]",
    )!;
    const p = panel.getBoundingClientRect();
    const out: string[] = [];
    if (panel.scrollWidth > panel.clientWidth)
      out.push(
        `panel scrolls sideways (${panel.scrollWidth} > ${panel.clientWidth})`,
      );
    for (const el of panel.querySelectorAll<HTMLElement>(
      "button, select, input, h4, label > span",
    )) {
      const r = el.getBoundingClientRect();
      if (r.width === 0) continue;
      const name = el.dataset.testid || el.textContent?.trim() || el.tagName;
      if (r.left < p.left - 0.5 || r.right > p.right + 0.5)
        out.push(`${name}: outside the panel`);
      const lineHeight =
        parseFloat(getComputedStyle(el).lineHeight) ||
        parseFloat(getComputedStyle(el).fontSize) * 1.4;
      if (
        el.tagName !== "INPUT" &&
        el.tagName !== "SELECT" &&
        r.height > lineHeight * 1.6 + 8
      )
        out.push(`${name}: wraps`);
      if (
        el.tagName !== "SELECT" &&
        el.tagName !== "INPUT" &&
        el.scrollWidth > el.clientWidth + 0.5
      )
        out.push(`${name}: cut off`);
    }
    const select = panel.querySelector<HTMLSelectElement>(
      "[data-testid=blend-select]",
    )!;
    const ctx = document.createElement("canvas").getContext("2d")!;
    ctx.font = getComputedStyle(select).font;
    const longest = Math.max(
      ...[...select.options].map((o) => ctx.measureText(o.text).width),
    );
    // Room for the text plus the menu's arrow and padding.
    if (select.clientWidth < longest + 28)
      out.push(
        `blend menu too narrow (${select.clientWidth} for ${Math.ceil(longest)} px of text)`,
      );
    return out;
  });
}

async function openWithPanel(page: Page, layersWidth: number): Promise<void> {
  await page.addInitScript(
    (w) =>
      localStorage.setItem(
        "make-a-meme.panelWidths",
        JSON.stringify({ files: 200, layers: w }),
      ),
    layersWidth,
  );
  await openApp(page);
  await hooks(page).newDocument(400, 300);
  await hooks(page).addRawLayer(solid(400, 300, [50, 80, 130, 255]), {
    name: "A photo with a long name",
  });
  await hooks(page).selectLayer("A photo with a long name");
  await expect(page.getByTestId("properties")).toBeVisible();
}

// 240 px is the panel's default width and 140 px the narrowest it can be dragged to
// (src/ui/App.tsx); 1280 px is the desktop window's default width.
// Windows draws the UI in Segoe UI, wider than the font these tests get on Linux; DejaVu
// Sans is wider still, so passing with it leaves room for Segoe UI.
for (const font of ["", "DejaVu Sans"]) {
  for (const layers of [240, 140, 480]) {
    test(`Properties fit the panel at ${layers} px${font && `, in ${font}`}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await openWithPanel(page, layers);
      if (font)
        await page.addStyleTag({
          content: `:root, button, input, select { font-family: "${font}" !important; }`,
        });
      expect(await misfits(page)).toEqual([]);
      // With filters on, the values are at their widest.
      await page.getByTestId("deep-fry").click();
      await page.getByTestId("hue-slider").fill("-180");
      expect(await misfits(page)).toEqual([]);
    });
  }
}
