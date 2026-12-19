import { describe, expect, it } from "vitest";
import { appTitle, versionLabel } from "../../src/app/app-info";

describe("app title and version label", () => {
  it("a versioned release shows just the version", () => {
    expect(appTitle("0.2.0", "")).toBe("Make-A-Meme 0.2.0");
    expect(versionLabel("0.2.0", "")).toBe("v0.2.0");
  });

  it("a dev build adds its build name, matching the pre-release on GitHub", () => {
    expect(appTitle("0.2.0", "dev-7e18f54")).toBe("Make-A-Meme 0.2.0 (dev-7e18f54)");
    expect(versionLabel("0.2.0", "dev-7e18f54")).toBe("v0.2.0 · dev-7e18f54");
  });

  it("defaults to the build-time constants", () => {
    expect(appTitle()).toBe("Make-A-Meme 0.0.0-test");
  });
});
