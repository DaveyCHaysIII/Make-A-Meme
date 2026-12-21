/**
 * Every e2e test imports `test` and `expect` from here. After each test that passed, the
 * leak check (#73) runs on the app in its page: every image in the store has a holder
 * (src/app/editor.ts, imageHolders), and every image a layer on screen uses still exists.
 * A forgotten free, or a freed image still in use, fails the test.
 */
import { expect, test as base } from "@playwright/test";

export const test = base.extend<{ leakCheck: void }>({
  leakCheck: [
    async ({ page }, use, testInfo) => {
      await use();
      if (testInfo.status !== testInfo.expectedStatus) return;
      const hasApp = await page
        .evaluate(() => typeof (window as unknown as { __makeAMeme?: object }).__makeAMeme === "object")
        .catch(() => false);
      if (!hasApp) return;
      // A font load or an export may still be finishing: give it a moment to settle.
      await expect
        .poll(
          () => page.evaluate(() => (window as unknown as { __makeAMeme: { checkImages(): unknown } }).__makeAMeme.checkImages()),
          { message: "image leak check (#73): every image has a holder, every image in use exists", timeout: 3000 },
        )
        .toEqual({ unreferenced: [], missing: [] });
    },
    { auto: true },
  ],
});

export { expect };
