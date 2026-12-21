import { expect, test } from "./helpers/test";

test("app boots with a WebGL2 working surface and no errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  await page.goto("/");
  await expect(page.getByTestId("status")).toHaveAttribute("data-gl", "ok");

  const box = await page.getByTestId("canvas").boundingBox();
  expect(box?.width).toBeGreaterThan(100);
  expect(box?.height).toBeGreaterThan(100);
  expect(errors).toEqual([]);
});
