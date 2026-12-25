import { describe, expect, it } from "vitest";
import { dragCropHandle, isCropped, moveCropRect, outputRect, regionStep, sameComposite, viewRegion, cropFrameOf } from "../../src/model/crop";
import { canvasState, emptyIfNoLayers, EMPTY_DOC, insertLayer, removeLayer, resizeCanvas, withSize, type Doc, type ImageLayer } from "../../src/model/document";
import { setCropCommand } from "../../src/commands/canvas-commands";
import { removeLayerCommand } from "../../src/commands/layer-commands";
import { referenceComposite } from "../../src/render/reference";
import type { RgbaImage } from "../../src/render/pixels";

const MAX = 16384;
const start = { x: 10, y: 20, width: 100, height: 50 };

function layer(id: string, w: number, h: number, x: number, y: number): ImageLayer {
  return { kind: "image", id, name: id, imageId: id, width: w, height: h, visible: true, opacity: 1, blendMode: "normal", transform: { x, y, scaleX: 1, scaleY: 1, rotation: 0 } };
}

const doc400 = (): Doc => insertLayer(resizeCanvas(EMPTY_DOC, 400, 300), layer("a", 400, 300, 200, 150));

describe("dragCropHandle", () => {
  it("moves only the dragged edge; the opposite one stays", () => {
    expect(dragCropHandle(start, "e", [150, 999], false, MAX)).toEqual({ x: 10, y: 20, width: 140, height: 50 });
    expect(dragCropHandle(start, "w", [0, 999], false, MAX)).toEqual({ x: 0, y: 20, width: 110, height: 50 });
    expect(dragCropHandle(start, "n", [999, 0], false, MAX)).toEqual({ x: 10, y: 0, width: 100, height: 70 });
    expect(dragCropHandle(start, "se", [60, 45], false, MAX)).toEqual({ x: 10, y: 20, width: 50, height: 25 });
  });

  it("rounds to whole pixels and never turns inside out", () => {
    expect(dragCropHandle(start, "e", [60.6, 0], false, MAX).width).toBe(51);
    const flipped = dragCropHandle(start, "e", [-500, 0], false, MAX);
    expect(flipped).toEqual({ x: 10, y: 20, width: 1, height: 50 });
    expect(dragCropHandle(start, "w", [900, 0], false, MAX)).toEqual({ x: 109, y: 20, width: 1, height: 50 });
  });

  it("can reach past the canvas (negative and beyond)", () => {
    expect(dragCropHandle(start, "nw", [-40, -30], false, MAX)).toEqual({ x: -40, y: -30, width: 150, height: 100 });
  });

  it("keeps the shape with Shift: a corner follows the side that moved further", () => {
    const r = dragCropHandle(start, "se", [310, 30], true, MAX);
    expect(r.width / r.height).toBeCloseTo(2, 5);
    expect(r).toEqual({ x: 10, y: 20, width: 300, height: 150 });
    // An edge with Shift grows the other side about the middle.
    const e = dragCropHandle(start, "e", [210, 0], true, MAX);
    expect(e).toEqual({ x: 10, y: -5, width: 200, height: 100 });
  });

  it("stays within the largest side the GPU can draw", () => {
    expect(dragCropHandle(start, "e", [1e9, 0], false, 4096).width).toBe(4096);
    const r = dragCropHandle(start, "se", [1e6, 0], true, 4096);
    expect(r.width).toBeLessThanOrEqual(4096);
    expect(r.width / r.height).toBeCloseTo(2, 2);
  });
});

describe("moveCropRect", () => {
  it("moves by whole pixels", () => {
    expect(moveCropRect(start, 5.4, -30.6)).toEqual({ x: 15, y: -11, width: 100, height: 50 });
  });
});

describe("outputRect and isCropped", () => {
  it("is the canvas without a frame, or with the frame off", () => {
    const doc = doc400();
    expect(outputRect(doc)).toEqual({ x: 0, y: 0, width: 400, height: 300 });
    const off = { ...doc, crop: { x: 5, y: 5, width: 10, height: 10, enabled: false } };
    expect(outputRect(off)).toEqual({ x: 0, y: 0, width: 400, height: 300 });
    expect(isCropped(off)).toBe(false);
    expect(cropFrameOf(doc)).toEqual({ x: 0, y: 0, width: 400, height: 300, enabled: false });
  });

  it("is the frame when it's on; a frame exactly around the canvas isn't 'cropped'", () => {
    const doc = { ...doc400(), crop: { x: -5, y: 5, width: 10, height: 10, enabled: true } };
    expect(outputRect(doc)).toEqual({ x: -5, y: 5, width: 10, height: 10 });
    expect(isCropped(doc)).toBe(true);
    expect(isCropped({ ...doc, crop: { x: 0, y: 0, width: 400, height: 300, enabled: true } })).toBe(false);
  });
});

describe("viewRegion", () => {
  it("is the canvas when everything is on it", () => {
    expect(viewRegion(doc400(), MAX)).toEqual({ x: 0, y: 0, width: 400, height: 300 });
  });

  it("takes in the frame and layers hanging off, up to half the longer side around the canvas", () => {
    // Spans x 370..470 and y -60..40: rounded out to 64-pixel steps past the canvas.
    let doc = insertLayer(doc400(), layer("off", 100, 100, 420, -10));
    expect(viewRegion(doc, MAX)).toEqual({ x: 0, y: -64, width: 464 + 64, height: 364 });
    // A little further doesn't change it, so the GPU keeps its buffers.
    expect(viewRegion(insertLayer(doc400(), layer("off", 100, 100, 425, -12)), MAX)).toEqual(viewRegion(doc, MAX));
    doc = insertLayer(doc, layer("far", 10, 10, 5000, 5000));
    expect(viewRegion(doc, MAX)).toEqual({ x: 0, y: -64, width: 600, height: 564 });
    // The frame is always in, however far out (rounded out to a step too).
    doc = { ...doc, crop: { x: -900, y: 0, width: 10, height: 10, enabled: false } };
    expect(viewRegion(doc, MAX).x).toBe(-960);
  });

  it("grows past the canvas in steps of an eighth of the longer side", () => {
    expect(regionStep({ width: 400, height: 300 })).toBe(64);
    expect(regionStep({ width: 100, height: 20 })).toBe(64);
    expect(regionStep({ width: 4148, height: 3319 })).toBe(576);
    expect(regionStep({ width: 3000, height: 6000 })).toBe(768);
  });

  // The bug: on a 4148 × 3319 photo, every frame of dragging the frame out past the canvas
  // gave the region a new size, so the GPU remade two photo-sized buffers on each one.
  const photo = (): Doc => insertLayer(resizeCanvas(EMPTY_DOC, 4148, 3319), layer("p", 4148, 3319, 2074, 1659.5));
  const sizes = (frames: Doc["crop"][]): Set<string> => {
    const out = new Set<string>();
    for (const crop of frames) {
      const r = viewRegion({ ...photo(), crop }, MAX);
      out.add(`${r.width}x${r.height}`);
    }
    return out;
  };

  it("keeps its size while a handle is dragged out past the canvas a pixel at a time", () => {
    // The se corner dragged 0..1000 pixels out, one pixel per frame: 1001 frames.
    const frames = Array.from({ length: 1001 }, (_, i) => ({ x: 0, y: 0, width: 4148 + i, height: 3319 + i, enabled: true }));
    // Two sizes per axis at most (+576, +1152), plus the canvas: a handful of sizes, not 1001.
    expect(sizes(frames).size).toBeLessThanOrEqual(3);
  });

  it("keeps its size while the nw handle, the w edge or the whole frame goes out past the canvas", () => {
    const nw = Array.from({ length: 500 }, (_, i) => ({ x: -i, y: -i, width: 4148 + i, height: 3319 + i, enabled: true }));
    expect(sizes(nw).size).toBeLessThanOrEqual(2);
    const w = Array.from({ length: 500 }, (_, i) => ({ x: -i, y: 0, width: 4148 + i, height: 3319, enabled: true }));
    expect(sizes(w).size).toBeLessThanOrEqual(2);
    // A small frame moved from inside the canvas out across its right edge.
    const move = Array.from({ length: 1200 }, (_, i) => ({ x: 3500 + i, y: 1000, width: 1000, height: 800, enabled: true }));
    expect(sizes(move).size).toBeLessThanOrEqual(4);
  });

  it("always holds the frame, wherever it is dragged", () => {
    for (const crop of [
      { x: 0, y: 0, width: 4149, height: 3320, enabled: true },
      { x: -1, y: -577, width: 10, height: 10, enabled: true },
      { x: 4000, y: 3000, width: 1153, height: 900, enabled: false },
    ]) {
      const r = viewRegion({ ...photo(), crop }, MAX);
      expect(r.x).toBeLessThanOrEqual(crop.x);
      expect(r.y).toBeLessThanOrEqual(crop.y);
      expect(r.x + r.width).toBeGreaterThanOrEqual(crop.x + crop.width);
      expect(r.y + r.height).toBeGreaterThanOrEqual(crop.y + crop.height);
      expect(r.width % 64 === 4148 % 64 || r.width === 4148).toBe(true);
    }
  });

  it("is the canvas while the frame stays on it", () => {
    const frames = Array.from({ length: 300 }, (_, i) => ({ x: i, y: i, width: 4148 - 2 * i, height: 3319 - 2 * i, enabled: true }));
    expect([...sizes(frames)]).toEqual(["4148x3319"]);
  });

  it("fits in one texture, keeping what export takes", () => {
    const doc = { ...insertLayer(doc400(), layer("off", 100, 100, 420, 150)), crop: { x: 300, y: 0, width: 100, height: 300, enabled: true } };
    const r = viewRegion(doc, 200);
    expect(r.width).toBe(200);
    expect(r.x).toBeLessThanOrEqual(300);
    expect(r.x + r.width).toBeGreaterThanOrEqual(400);
  });
});

describe("sameComposite", () => {
  it("is true when only the crop frame differs, so a frame drag doesn't composite again", () => {
    const doc = doc400();
    expect(sameComposite(doc, doc)).toBe(true);
    expect(sameComposite({ ...doc, crop: { x: -50, y: 0, width: 500, height: 300, enabled: true } }, doc)).toBe(true);
    expect(sameComposite(doc, null)).toBe(false);
  });

  it("is false when the layers or the canvas size change", () => {
    const doc = doc400();
    expect(sameComposite(insertLayer(doc, layer("b", 10, 10, 5, 5)), doc)).toBe(false);
    expect(sameComposite({ ...doc, layers: [...doc.layers] }, doc)).toBe(false);
    expect(sameComposite({ ...doc, width: 401 }, doc)).toBe(false);
  });
});

describe("crop frame in the document", () => {
  it("setCropCommand changes only the frame, and undoes to no frame", () => {
    const doc = doc400();
    const cmd = setCropCommand({ x: 1, y: 2, width: 3, height: 4, enabled: true }, "Resize crop frame");
    const after = cmd.apply(doc);
    expect(after.crop).toEqual({ x: 1, y: 2, width: 3, height: 4, enabled: true });
    expect(after.layers).toBe(doc.layers);
    const back = cmd.revert(after);
    expect(back).toEqual(doc);
    expect("crop" in back).toBe(false);
  });

  it("emptying the canvas forgets the frame; undo brings it back", () => {
    const doc = { ...doc400(), crop: { x: 1, y: 2, width: 3, height: 4, enabled: true } };
    const state = canvasState(doc);
    const empty = emptyIfNoLayers(removeLayer(doc, "a"));
    expect(empty.crop).toBeUndefined();
    expect(withSize(empty, state).crop).toEqual(doc.crop);
    const cmd = removeLayerCommand("a");
    const gone = cmd.apply(doc);
    expect(gone.crop).toBeUndefined();
    expect(cmd.revert(gone).crop).toEqual(doc.crop);
  });
});

describe("referenceComposite with a region", () => {
  it("draws the layers past the canvas edge, transparent where there are none", () => {
    // A 4 × 4 canvas; a 2 × 2 red layer hanging off its right edge (x 3..5).
    const doc = insertLayer(resizeCanvas(EMPTY_DOC, 4, 4), layer("a", 2, 2, 4, 1));
    const red: RgbaImage = { width: 2, height: 2, data: new Uint8Array([255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255]) };
    const out = referenceComposite(doc, new Map([["a", red]]), { region: { x: 2, y: 0, width: 5, height: 3 } });
    expect([out.width, out.height]).toEqual([5, 3]);
    const at = (x: number, y: number) => Array.from(out.data.slice((y * 5 + x) * 4, (y * 5 + x) * 4 + 4));
    expect(at(1, 0)).toEqual([255, 0, 0, 255]); // canvas x 3
    expect(at(2, 1)).toEqual([255, 0, 0, 255]); // canvas x 4: past the edge
    expect(at(4, 1)).toEqual([0, 0, 0, 0]);
    expect(at(0, 2)).toEqual([0, 0, 0, 0]);
  });
});
