import { type Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { gradient, hooks, openApp } from "./helpers/fixtures";

const at = (x: number, y: number) => ({ x, y, scaleX: 1, scaleY: 1, rotation: 0 });

test.beforeEach(async ({ page }) => {
  await openApp(page);
  const api = hooks(page);
  await api.newDocument(64, 48);
  await api.addRawLayer(gradient(64, 48), { transform: at(32, 24), name: "pic" });
  await api.selectLayer("pic");
});

const pic = async (page: Page) => (await hooks(page).layer("pic"))!;

/** Clicks the number beside a slider and returns the text box that replaces it. */
async function edit(page: Page, name: string) {
  await page.getByTestId(`${name}-value`).click();
  const input = page.getByTestId(`${name}-value-input`);
  await expect(input).toBeFocused();
  return input;
}

test.describe("typing a value beside a slider", () => {
  test("Enter applies a typed value as one undo step", async ({ page }) => {
    const api = hooks(page);
    const depth = await api.undoDepth();
    const input = await edit(page, "opacity");
    // The old value is selected, so typing replaces it.
    await page.keyboard.type("50");
    await input.press("Enter");
    await expect(page.getByTestId("opacity-value")).toHaveText("50%");
    expect((await pic(page)).opacity).toBeCloseTo(0.5);
    expect(await api.undoDepth()).toBe(depth + 1);
    expect(await api.undoLabel()).toBe("Change opacity");
    await page.keyboard.press("Control+z");
    expect((await pic(page)).opacity).toBe(1);
  });

  test("units are optional, values are clamped, and clicking away applies", async ({ page }) => {
    await (await edit(page, "hue")).fill("-90°");
    await page.getByTestId("hue-value-input").press("Enter");
    expect((await pic(page)).adjust?.hue).toBe(-90);
    await (await edit(page, "saturation")).fill("900%");
    await page.getByTestId("saturation-value-input").press("Enter");
    expect((await pic(page)).adjust?.saturation).toBe(2);
    await (await edit(page, "brightness")).fill("25");
    await page.getByTestId("brightness-value-input").blur();
    await expect(page.getByTestId("brightness-value-input")).toHaveCount(0);
    expect((await pic(page)).adjust?.brightness).toBeCloseTo(0.25);
  });

  test("Escape and nonsense put the old value back without an undo step", async ({ page }) => {
    const api = hooks(page);
    const depth = await api.undoDepth();
    const input = await edit(page, "opacity");
    await input.press("ArrowDown");
    await input.press("Shift+ArrowDown");
    await expect(input).toHaveValue("89");
    // Arrows preview on the canvas before anything is applied.
    expect((await pic(page)).opacity).toBe(1);
    await input.press("Escape");
    await expect(page.getByTestId("opacity-value")).toHaveText("100%");
    expect((await pic(page)).opacity).toBe(1);
    await (await edit(page, "opacity")).fill("abc");
    await page.getByTestId("opacity-value-input").press("Enter");
    await expect(page.getByTestId("opacity-value")).toHaveText("100%");
    expect(await api.undoDepth()).toBe(depth);
  });

  test("opening a value and leaving it unchanged is not an undo step", async ({ page }) => {
    const api = hooks(page);
    const depth = await api.undoDepth();
    await (await edit(page, "opacity")).press("Enter");
    await (await edit(page, "hue")).fill("0°");
    await page.getByTestId("hue-value-input").blur();
    const input = await edit(page, "contrast");
    await input.press("ArrowUp");
    await input.press("ArrowDown");
    await input.press("Enter");
    expect(await api.undoDepth()).toBe(depth);
    // Typed text, then Escape: nothing changes either.
    await (await edit(page, "opacity")).fill("20");
    await page.getByTestId("opacity-value-input").press("Escape");
    await expect(page.getByTestId("opacity-value")).toHaveText("100%");
    expect(await api.undoDepth()).toBe(depth);
  });

  test("arrows step the value and Enter applies it", async ({ page }) => {
    const input = await edit(page, "contrast");
    await input.press("Shift+ArrowUp");
    await input.press("ArrowUp");
    await input.press("Enter");
    expect((await pic(page)).adjust?.contrast).toBeCloseTo(0.11);
  });

  test("typing keys in the box does not switch tools", async ({ page }) => {
    const input = await edit(page, "opacity");
    await page.keyboard.type("b");
    await expect(page.getByTestId("tool-brush")).toHaveAttribute("aria-pressed", "false");
    await input.press("Escape");
  });

  test("'off' turns off posterize and JPEG", async ({ page }) => {
    await (await edit(page, "posterize")).fill("6");
    await page.getByTestId("posterize-value-input").press("Enter");
    expect((await pic(page)).filters?.posterize).toBe(6);
    await (await edit(page, "posterize")).fill("off");
    await page.getByTestId("posterize-value-input").press("Enter");
    // An Off value opens as "off", not as the slider's off position.
    await expect(await edit(page, "posterize")).toHaveValue("off");
    await page.getByTestId("posterize-value-input").press("Enter");
    await expect(page.getByTestId("posterize-value")).toHaveText("Off");
    await (await edit(page, "jpeg")).fill("30");
    await page.getByTestId("jpeg-value-input").press("Enter");
    expect((await pic(page)).filters?.jpeg).toBeCloseTo(0.3);
    await (await edit(page, "jpeg")).fill("Off");
    await page.getByTestId("jpeg-value-input").press("Enter");
    expect((await pic(page)).filters).toBeUndefined();
  });

  test("brush size: an exact small size, clamped, Escape restores", async ({ page }) => {
    await page.keyboard.press("b");
    await (await edit(page, "brush-size")).fill("3");
    await page.getByTestId("brush-size-value-input").press("Enter");
    await expect(page.getByTestId("brush-size-value")).toHaveText("3px");
    await expect(page.getByTestId("brush-size")).toHaveValue("3");
    await (await edit(page, "brush-size")).fill("0");
    await page.getByTestId("brush-size-value-input").press("Enter");
    await expect(page.getByTestId("brush-size-value")).toHaveText("1px");
    const input = await edit(page, "brush-size");
    await input.press("Shift+ArrowUp");
    await expect(page.getByTestId("brush-size")).toHaveValue("11");
    await input.press("Escape");
    await expect(page.getByTestId("brush-size-value")).toHaveText("1px");
    await (await edit(page, "brush-hardness")).fill("40%");
    await page.getByTestId("brush-hardness-value-input").press("Enter");
    await expect(page.getByTestId("brush-hardness-value")).toHaveText("40%");
  });
});

test("holding Alt shows what it does for the Brush and the Eraser", async ({ page }) => {
  const hint = page.getByTestId("alt-hint");
  await page.keyboard.press("b");
  await expect(hint).toHaveCount(0);
  await page.keyboard.down("Alt");
  await expect(hint).toHaveText("Pick colour");
  await page.keyboard.up("Alt");
  await expect(hint).toHaveCount(0);
  await page.keyboard.press("e");
  await page.keyboard.down("Alt");
  await expect(hint).toHaveText("Restoring");
  // The hint hangs under the tool bar, over the canvas, clear of the Layers panel.
  const bar = (await page.getByTestId("toolbar").boundingBox())!;
  const box = (await hint.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  const panel = (await page.getByTestId("layers-panel").boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(panel.x);
  await page.keyboard.up("Alt");
  await expect(hint).toHaveCount(0);
  // Other tools say nothing.
  await page.keyboard.press("v");
  await page.keyboard.down("Alt");
  await expect(hint).toHaveCount(0);
  await page.keyboard.up("Alt");
});

test("the Alt hint goes away when the window loses focus", async ({ page }) => {
  await page.keyboard.press("e");
  await page.keyboard.down("Alt");
  await expect(page.getByTestId("alt-hint")).toBeVisible();
  // Alt+Tab away: the keyup goes to another window.
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(page.getByTestId("alt-hint")).toHaveCount(0);
  await page.keyboard.up("Alt");
});
