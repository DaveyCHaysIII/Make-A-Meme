import { describe, expect, it } from "vitest";
import { dragCropHandle, isCropped, moveCropRect, outputRect, viewRegion, cropFrameOf } from "../../src/model/crop";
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

  it("takes in layers hanging off, up to half the longer side around the canvas", () => {
    // Spans x 370..470 and y -60..40: rounded out to 64-pixel steps past the canvas.
    let doc = insertLayer(doc400(), layer("off", 100, 100, 420, -10));
    expect(viewRegion(doc, MAX)).toEqual({ x: 0, y: -64, width: 464 + 64, height: 364 });
    // A little further doesn't change it, so the GPU keeps its buffers.
    expect(viewRegion(insertLayer(doc400(), layer("off", 100, 100, 425, -12)), MAX)).toEqual(viewRegion(doc, MAX));
    // Half past the limit: in up to the limit.
    expect(viewRegion(insertLayer(doc400(), layer("half", 400, 10, 700, 150)), MAX)).toEqual({ x: 0, y: 0, width: 600, height: 300 });
    // Wholly past it, nothing of it can show, so it doesn't grow the region at all.
    doc = insertLayer(doc, layer("far", 10, 10, 5000, 5000));
    expect(viewRegion(doc, MAX)).toEqual({ x: 0, y: -64, width: 528, height: 364 });
  });

  it("doesn't grow with a frame dragged out over empty space (no GPU buffers per drag frame)", () => {
    // The bug: on a 4148 × 3319 photo every pixel of a drag past the canvas made the region,
    // and so two canvas-sized GPU buffers, anew.
    const photo = insertLayer(resizeCanvas(EMPTY_DOC, 4148, 3319), layer("photo", 4148, 3319, 2074, 1659.5));
    const canvas = { x: 0, y: 0, width: 4148, height: 3319 };
    const start = { ...canvas, enabled: true };
    const seen = new Set<string>();
    for (let i = 0; i <= 3000; i += 7) {
      for (const handle of ["se", "nw", "e", "n"] as const) {
        const sign = handle === "nw" || handle === "n" ? -1 : 1;
        const rect = dragCropHandle(start, handle, [4148 / 2 + sign * (2074 + i), 3319 / 2 + sign * (1659.5 + i)], false, MAX);
        seen.add(JSON.stringify(viewRegion({ ...photo, crop: { ...rect, enabled: true } }, MAX)));
      }
      // Moving the whole frame out, and a frame turned off.
      seen.add(JSON.stringify(viewRegion({ ...photo, crop: { ...moveCropRect(start, i, -i), enabled: true } }, MAX)));
      seen.add(JSON.stringify(viewRegion({ ...photo, crop: { ...moveCropRect(start, -i, i), enabled: false } }, MAX)));
    }
    expect([...seen]).toEqual([JSON.stringify(canvas)]);
  });

  it("lets in a far-out layer the frame reaches over, in steps", () => {
    const doc = insertLayer(doc400(), layer("far", 100, 100, 950, 150)); // x 900..1000
    expect(viewRegion(doc, MAX)).toEqual({ x: 0, y: 0, width: 400, height: 300 });
    const at = (right: number) => viewRegion({ ...doc, crop: { x: 0, y: 0, width: right, height: 300, enabled: true } }, MAX);
    // The frame reaches to 930: the layer shows up to the next step past it.
    expect(at(930)).toEqual({ x: 0, y: 0, width: 400 + 576, height: 300 });
    // A few pixels more stays in the same step.
    expect(at(950)).toEqual(at(930));
    expect(at(970)).toEqual(at(930));
    expect(at(980).width).toBe(1040);
    // Past the layer, the frame takes no more.
    expect(at(2000).width).toBe(1040);
  });

  it("fits in one texture, keeping what export takes", () => {
    const doc = { ...insertLayer(doc400(), layer("off", 100, 100, 420, 150)), crop: { x: 300, y: 0, width: 100, height: 300, enabled: true } };
    const r = viewRegion(doc, 200);
    expect(r.width).toBe(200);
    expect(r.x).toBeLessThanOrEqual(300);
    expect(r.x + r.width).toBeGreaterThanOrEqual(400);
  });

  it("keeps the canvas when the frame is wholly over empty space and the region must shrink", () => {
    const doc = { ...insertLayer(doc400(), layer("off", 100, 100, 520, 150)), crop: { x: -2000, y: 0, width: 50, height: 300, enabled: true } };
    expect(viewRegion(doc, 450)).toEqual({ x: 0, y: 0, width: 450, height: 300 });
    // Over the canvas's columns but far above it: still the canvas that is kept.
    const above = { ...doc, crop: { x: 380, y: -3000, width: 20, height: 50, enabled: true } };
    expect(viewRegion(above, 450)).toEqual({ x: 0, y: 0, width: 450, height: 300 });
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
