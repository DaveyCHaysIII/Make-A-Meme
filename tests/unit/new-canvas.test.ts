import { describe, expect, it } from "vitest";
import { History } from "../../src/commands/history";
import { newCanvasCommand } from "../../src/commands/canvas-commands";
import { addLayerCommand, importImageCommand } from "../../src/commands/layer-commands";
import { EMPTY_DOC, type ImageLayer } from "../../src/model/document";
import { blankPixels, CANVAS_PRESETS, canvasLayerName, clampCanvasSide, DEFAULT_NEW_CANVAS } from "../../src/model/new-canvas";
import { IDENTITY_TRANSFORM } from "../../src/model/transform";

function bare(id: string, width: number, height: number): Omit<ImageLayer, "transform"> {
  return { kind: "image", id, name: id, imageId: `img-${id}`, width, height, visible: true, opacity: 1, blendMode: "normal" };
}

describe("new canvas model (#85)", () => {
  it("starts at 1920 × 1080 with 1:1, 16:9 and 9:16 presets", () => {
    expect(DEFAULT_NEW_CANVAS).toEqual({ width: 1920, height: 1080 });
    expect(CANVAS_PRESETS.map((p) => [p.label, p.width / p.height])).toEqual([
      ["1:1", 1],
      ["16:9", 16 / 9],
      ["9:16", 9 / 16],
    ]);
  });

  it("keeps a side a whole number from 1 to the limit", () => {
    expect(clampCanvasSide(640.6, 8192, 1920)).toBe(641);
    expect(clampCanvasSide(0, 8192, 1920)).toBe(1);
    expect(clampCanvasSide(-5, 8192, 1920)).toBe(1);
    expect(clampCanvasSide(99999, 8192, 1920)).toBe(8192);
    expect(clampCanvasSide(NaN, 8192, 1920)).toBe(1920);
    expect(clampCanvasSide(NaN, 1000, 1920)).toBe(1000);
  });

  it("fills pixels with the colour, or leaves them transparent", () => {
    expect(Array.from(blankPixels(2, 1, null))).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(Array.from(blankPixels(2, 1, [255, 136, 0]))).toEqual([255, 136, 0, 255, 255, 136, 0, 255]);
    expect(blankPixels(1920, 1080, [1, 2, 3]).length).toBe(1920 * 1080 * 4);
  });

  it("names the layer for its background", () => {
    expect(canvasLayerName(null)).toBe("Blank canvas");
    expect(canvasLayerName([255, 255, 255])).toBe("Background");
  });
});

describe("newCanvasCommand", () => {
  it("replaces the document with one layer filling a canvas its size; undo brings it all back", () => {
    const h = new History(EMPTY_DOC);
    h.execute(importImageCommand(bare("photo", 400, 300)));
    h.execute(addLayerCommand({ ...bare("sticker", 40, 30), transform: IDENTITY_TRANSFORM }));
    const before = h.doc;
    h.execute(newCanvasCommand(bare("blank", 1920, 1080)));
    expect(h.doc.width).toBe(1920);
    expect(h.doc.height).toBe(1080);
    expect(h.doc.layers.map((l) => l.id)).toEqual(["blank"]);
    expect(h.doc.layers[0]!.transform).toEqual({ x: 960, y: 540, scaleX: 1, scaleY: 1, rotation: 0 });
    expect(h.undoLabel).toBe("New canvas");
    h.undo();
    expect(h.doc).toBe(before);
    h.redo();
    expect(h.doc.layers.map((l) => l.id)).toEqual(["blank"]);
  });

  it("works on an empty canvas too", () => {
    const h = new History(EMPTY_DOC);
    h.execute(newCanvasCommand(bare("blank", 10, 20)));
    expect([h.doc.width, h.doc.height]).toEqual([10, 20]);
    h.undo();
    expect(h.doc).toBe(EMPTY_DOC);
  });

  it("frees the new canvas's pixels if it is undone and replaced by another step", () => {
    const released: string[] = [];
    const h = new History(EMPTY_DOC, 200, (ids) => released.push(...ids));
    h.execute(newCanvasCommand(bare("blank", 10, 10)));
    h.undo();
    h.execute(importImageCommand(bare("photo", 10, 10)));
    expect(released).toEqual(["img-blank"]);
  });

  it("frees the old canvas's pixels once the step falls off the undo history", () => {
    const released: string[] = [];
    const h = new History(EMPTY_DOC, 1, (ids) => released.push(...ids));
    h.execute(importImageCommand(bare("photo", 10, 10)));
    h.execute(newCanvasCommand(bare("blank", 10, 10)));
    h.execute(addLayerCommand({ ...bare("later", 5, 5), transform: IDENTITY_TRANSFORM }));
    expect(released).toEqual(["img-photo"]);
  });
});
