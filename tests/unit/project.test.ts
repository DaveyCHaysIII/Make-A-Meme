import { describe, expect, it } from "vitest";
import { FORMAT, fromProject, ProjectError, toProject } from "../../src/model/project";
import type { Doc, Layer } from "../../src/model/document";
import { DEFAULT_TEXT_STYLE } from "../../src/model/text";

const photo: Layer = {
  kind: "image",
  id: "layer-1",
  name: "photo",
  visible: true,
  opacity: 0.8,
  blendMode: "multiply",
  transform: { x: 200, y: 150, scaleX: -1.5, scaleY: 0.5, rotation: 0.3 },
  imageId: "img-a",
  width: 400,
  height: 300,
  maskId: "img-mask",
  fileId: "file-1",
  cutout: { regions: [{ mode: "add", points: [{ x: 1, y: 2 }, { x: 30, y: 2 }, { x: 15, y: 40 }] }], feather: 4, invert: true },
  adjust: { brightness: 0.1, contrast: -0.2, saturation: 1.5, hue: 30, bw: false },
  filters: { deepFry: 0.4, jpeg: 0.6, posterize: 4 },
};
const caption: Layer = {
  kind: "text",
  id: "layer-2",
  name: "TOP TEXT",
  visible: false,
  opacity: 1,
  blendMode: "normal",
  transform: { x: 200, y: 20, scaleX: 1, scaleY: 1, rotation: 0 },
  text: "TOP TEXT\nsecond line",
  style: { ...DEFAULT_TEXT_STYLE, size: 48, fill: "#ff0000" },
  anchor: "bottom",
  boxWidth: 380,
  imageId: "img-text",
  width: 380,
  height: 120,
};
const doc: Doc = { width: 400, height: 300, layers: [photo, caption], crop: { x: -10, y: 5, width: 300, height: 200, enabled: false } };
const files = [{ id: "file-1", name: "cat.png", imageId: "img-a" }];
const names: Record<string, string> = { "img-a": "images/1.png", "img-mask": "masks/1.png" };

function roundTrip(d: Doc = doc) {
  const json = JSON.parse(JSON.stringify(toProject({ doc: d, files, app: "test" }, (id) => names[id]!)));
  return { json, loaded: fromProject(json) };
}

describe("project files (M8, ADR 10)", () => {
  it("writes the current format and names images by their zip names", () => {
    const { json } = roundTrip();
    expect(json.format).toBe(FORMAT);
    expect(json.layers[0].image).toBe("images/1.png");
    expect(json.layers[0].mask).toBe("masks/1.png");
    expect(json.files).toEqual([{ id: "file-1", name: "cat.png", image: "images/1.png" }]);
    // Text is stored as text, not a picture.
    expect(json.layers[1].image).toBeUndefined();
    expect(json.layers[1].text).toBe("TOP TEXT\nsecond line");
  });

  it("round-trips every layer setting, the crop frame and the Files panel", () => {
    const { loaded } = roundTrip();
    expect(loaded.newer).toBe(false);
    expect(loaded.doc.width).toBe(400);
    expect(loaded.doc.crop).toEqual(doc.crop);
    expect(loaded.doc.layers[0]).toEqual({ ...photo, imageId: "images/1.png", maskId: "masks/1.png" });
    expect(loaded.doc.layers[1]).toEqual({ ...caption, imageId: "" });
    expect(loaded.files).toEqual([{ id: "file-1", name: "cat.png", image: "images/1.png" }]);
    expect(new Set(loaded.images)).toEqual(new Set(["images/1.png", "masks/1.png"]));
  });

  it("fills in defaults for settings a file doesn't have (additions need no new format)", () => {
    const loaded = fromProject({
      format: 1,
      canvas: { width: 100, height: 50 },
      layers: [{ kind: "image", image: "images/1.png", width: 10, height: 10 }, { kind: "text", text: "hi" }],
    });
    const [img, txt] = loaded.doc.layers;
    expect(img).toMatchObject({ visible: true, opacity: 1, blendMode: "normal", transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 } });
    expect(img!.adjust).toBeUndefined();
    expect(img!.filters).toBeUndefined();
    expect(txt).toMatchObject({ kind: "text", style: DEFAULT_TEXT_STYLE, anchor: "top" });
    expect(loaded.doc.crop).toBeUndefined();
    expect(loaded.files).toEqual([]);
  });

  it("keeps settings it doesn't know and writes them back", () => {
    const loaded = fromProject({
      format: 1,
      futureTopLevel: { a: 1 },
      canvas: { width: 100, height: 50 },
      layers: [{ kind: "image", image: "images/1.png", width: 10, height: 10, dropShadow: { blur: 4 } }],
    });
    expect(loaded.unknown).toEqual({ futureTopLevel: { a: 1 } });
    expect(loaded.doc.layers[0]!.unknown).toEqual({ dropShadow: { blur: 4 } });
    const again = toProject({ doc: loaded.doc, files: [], app: "test", unknown: loaded.unknown }, (id) => id);
    expect(again.futureTopLevel).toEqual({ a: 1 });
    expect((again.layers as Record<string, unknown>[])[0]!.dropShadow).toEqual({ blur: 4 });
  });

  it("says when a file is from a newer format, and skips layer kinds it can't draw", () => {
    const loaded = fromProject({
      format: FORMAT + 1,
      canvas: { width: 10, height: 10 },
      layers: [{ kind: "sticker3d", width: 5, height: 5 }, { kind: "text", text: "ok" }],
    });
    expect(loaded.newer).toBe(true);
    expect(loaded.doc.layers.map((l) => l.kind)).toEqual(["text"]);
  });

  it("keeps values in range and repairs bad ones rather than failing", () => {
    const loaded = fromProject({
      format: 1,
      canvas: { width: 100, height: 100 },
      layers: [
        {
          kind: "image", id: "same", image: "a.png", width: -5, height: "x", opacity: 7, blendMode: "glow",
          transform: { x: "far", scaleX: 0 }, adjust: { saturation: 99, hue: 999 }, filters: { posterize: 1000 },
          cutout: { regions: [{ mode: "add", points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }] },
        },
        { kind: "image", id: "same", image: "b.png", width: 2, height: 2 },
      ],
      crop: { width: 0, height: 10 },
    });
    const [a, b] = loaded.doc.layers;
    expect(a).toMatchObject({ width: 1, height: 1, opacity: 1, blendMode: "normal", transform: { x: 0, scaleX: 1 } });
    expect(a!.adjust).toMatchObject({ saturation: 2, hue: 180 });
    expect(a!.filters!.posterize).toBe(32);
    expect(a!.cutout).toBeUndefined(); // a two-point shape isn't a shape
    expect(b!.id).not.toBe(a!.id);
    expect(loaded.doc.crop).toBeUndefined();
  });

  it("refuses anything that isn't a project", () => {
    for (const bad of [null, [], "text", {}, { format: "1" }, { format: 0 }]) expect(() => fromProject(bad)).toThrow(ProjectError);
  });
});
