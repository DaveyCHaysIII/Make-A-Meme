import { expect, test } from "@playwright/test";
import { openApp } from "./helpers/fixtures";

// A drag that carries only a link list: what WebKitGTK reports for every Linux file
// manager drop, and what any browser sends for a dragged link. If the app doesn't claim
// it (preventDefault), a real webview opens the link itself and replaces the whole app.
for (const testId of ["viewport", "files-panel", "toolbar"]) {
  test(`a link-list drop on ${testId} is claimed, so it can't replace the app`, async ({ page }) => {
    await openApp(page);
    const claimed = await page.evaluate((id) => {
      const el = document.querySelector(`[data-testid="${id}"]`)!;
      const fire = (type: string) => {
        const dt = new DataTransfer();
        dt.setData("text/uri-list", "file:///home/user/Pictures/cat.png");
        const e = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt });
        el.dispatchEvent(e);
        return e.defaultPrevented;
      };
      return { dragover: fire("dragover"), drop: fire("drop") };
    }, testId);
    expect(claimed).toEqual({ dragover: true, drop: true });
    await expect(page.getByTestId("files-panel")).toBeVisible();
  });
}
