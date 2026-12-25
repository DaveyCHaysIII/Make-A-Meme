import { describe, expect, it } from "vitest";
import { isProjectName, packProject, ProjectFileError, unpackProject, unpremultiplied } from "../../src/app/project-file";

describe(".meme zip (M8)", () => {
  it("packs project.json and PNGs and unpacks them unchanged", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const blob = packProject({ format: 1, layers: [] }, new Map([["images/1.png", png]]));
    const { data, entries } = unpackProject(new Uint8Array(await blob.arrayBuffer()));
    expect(data).toEqual({ format: 1, layers: [] });
    expect([...entries.keys()]).toEqual(["images/1.png"]);
    expect(entries.get("images/1.png")).toEqual(png);
  });

  it("says a damaged file, a plain zip and bad JSON aren't projects", async () => {
    expect(() => unpackProject(new Uint8Array([1, 2, 3, 4]))).toThrow(ProjectFileError);
    const { zipSync } = await import("fflate");
    expect(() => unpackProject(zipSync({ "other.txt": new Uint8Array([1]) }))).toThrow(/no project.json/);
    expect(() => unpackProject(zipSync({ "project.json": new TextEncoder().encode("{oops") }))).toThrow(/damaged/);
  });

  it("recognises .meme names", () => {
    expect(isProjectName("icon.meme")).toBe(true);
    expect(isProjectName("ICON.MEME")).toBe(true);
    expect(isProjectName("icon.png")).toBe(false);
  });

  it("turns premultiplied pixels into straight ones", () => {
    expect([...unpremultiplied(new Uint8Array([100, 50, 0, 200, 9, 9, 9, 0, 255, 0, 0, 255]))]).toEqual([128, 64, 0, 200, 0, 0, 0, 0, 255, 0, 0, 255]);
  });
});
