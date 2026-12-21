import { type Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { gradient, hooks, openApp } from "./helpers/fixtures";

// A slider, checkbox or dropdown keeps focus after it is used. Tool keys and [ ] must still
// work then; the control keeps only the keys it uses itself (arrows, Space, Delete...).

const at = (x: number, y: number) => ({ x, y, scaleX: 1, scaleY: 1, rotation: 0 });
const pressed = (page: Page) => page.locator("[data-testid^=tool-][aria-pressed=true]");

test.beforeEach(async ({ page }) => {
  await openApp(page);
  const api = hooks(page);
  await api.newDocument(64, 48);
  await api.addRawLayer(gradient(64, 48), { transform: at(32, 24), name: "pic" });
  await api.selectLayer("pic");
});

test("tool keys work after a slider or checkbox in the Properties panel", async ({ page }) => {
  await page.getByTestId("hue-slider").focus();
  await page.getByTestId("hue-slider").fill("20");
  await expect(page.getByTestId("hue-slider")).toBeFocused();
  await page.keyboard.press("e");
  await expect(pressed(page)).toHaveAttribute("data-testid", "tool-eraser");
  await page.getByTestId("bw-toggle").check();
  await expect(page.getByTestId("bw-toggle")).toBeFocused();
  await page.keyboard.press("b");
  await expect(pressed(page)).toHaveAttribute("data-testid", "tool-brush");
  await page.getByTestId("blend-select").focus();
  // S is also the first letter of Screen and Soft light: it goes to the shortcut only.
  await page.keyboard.press("s");
  await expect(pressed(page)).toHaveAttribute("data-testid", "tool-scissors");
  await expect(page.getByTestId("blend-select")).toHaveValue("normal");
  // Letters that aren't tool keys still pick a blend mode by name.
  await page.keyboard.press("m");
  await expect(page.getByTestId("blend-select")).toHaveValue("multiply");
});

test("[ and ] change the brush size after the Size slider was used", async ({ page }) => {
  await page.keyboard.press("b");
  const size = page.getByTestId("brush-size");
  await size.focus();
  await size.fill("50");
  await expect(size).toBeFocused();
  await page.keyboard.press("]");
  await expect(page.getByTestId("brush-size-value")).not.toHaveText("50px");
  await page.keyboard.press("s");
  await expect(pressed(page)).toHaveAttribute("data-testid", "tool-scissors");
});

test("a focused slider keeps its own keys: arrows move it, Delete doesn't delete the layer", async ({ page }) => {
  const api = hooks(page);
  const hue = page.getByTestId("hue-slider");
  await hue.focus();
  await page.keyboard.press("ArrowRight");
  expect((await api.layer("pic"))?.adjust?.hue).toBe(1);
  expect((await api.layer("pic"))?.transform.x).toBe(32);
  await page.keyboard.press("Delete");
  expect(await api.layerNames()).toEqual(["pic"]);
});

test("clicking the canvas takes focus away from a panel control", async ({ page }) => {
  await page.getByTestId("hue-slider").focus();
  const box = (await page.getByTestId("canvas").boundingBox())!;
  // Click on the layer, so the Move tool keeps it selected and the panel stays.
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.click(cx, cy);
  await expect(page.getByTestId("hue-slider")).toBeVisible();
  await expect(page.getByTestId("hue-slider")).not.toBeFocused();
  // A typed value is applied when the canvas is clicked, as when clicking anywhere else.
  await page.getByTestId("hue-value").click();
  await page.keyboard.type("45");
  await page.mouse.click(cx, cy);
  await expect(page.getByTestId("hue-value")).toHaveText("+45°");
  await page.keyboard.press("e");
  await expect(pressed(page)).toHaveAttribute("data-testid", "tool-eraser");
});

test("clicking a layer row or a panel takes focus away from a slider", async ({ page }) => {
  const hue = page.getByTestId("hue-slider");
  await hue.focus();
  await page.getByTestId("layer-row").first().click();
  await expect(hue).not.toBeFocused();
  // So Delete deletes the layer, and the arrows nudge it, again.
  const api = hooks(page);
  await page.keyboard.press("ArrowRight");
  expect((await api.layer("pic"))?.transform.x).toBe(33);
  await hue.focus();
  await page.getByTestId("files-panel").click({ position: { x: 10, y: 200 } });
  await expect(hue).not.toBeFocused();
});

test("Space pans with a slider focused", async ({ page }) => {
  await page.getByTestId("hue-slider").focus();
  await page.keyboard.down("Space");
  await expect(page.getByTestId("viewport")).toHaveClass(/pan-ready/);
  await page.keyboard.up("Space");
});
