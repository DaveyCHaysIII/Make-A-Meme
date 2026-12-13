import { describe, expect, it } from "vitest";
import { dabSpacing, StrokePath, type DabPoint } from "../../src/tools/stroke-path";
import { dabAt, dabBounds, dabCoverage, referenceStroke, type StrokeStyle } from "../../src/render/brush-reference";
import { clampRect, MASK_NEUTRAL, PaintImage, unionRect } from "../../src/render/paint-image";

function all(path: StrokePath, points: DabPoint[]): DabPoint[] {
  return [...points.flatMap((p) => path.add(p)), ...path.end()];
}

describe("StrokePath", () => {
  it("places one dab for a click", () => {
    const path = new StrokePath(2);
    expect(all(path, [{ x: 5, y: 5 }])).toEqual([{ x: 5, y: 5 }]);
  });

  it("spaces dabs evenly along a straight line, ending near the last point", () => {
    const dabs = all(new StrokePath(2), [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 20, y: 0 },
    ]);
    expect(dabs).toHaveLength(11);
    dabs.forEach((d, i) => {
      expect(d.x).toBeCloseTo(i * 2, 5);
      expect(d.y).toBeCloseTo(0, 5);
    });
  });

  it("carries leftover distance across pointer samples", () => {
    const dabs = all(new StrokePath(3), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((x) => ({ x, y: 0 })));
    const gaps = dabs.slice(1).map((d, i) => d.x - dabs[i]!.x);
    for (const g of gaps) expect(g).toBeCloseTo(3, 5);
  });

  it("rounds corners instead of following them", () => {
    const dabs = all(new StrokePath(0.5), [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
    ]);
    // The corner point itself is never reached; the curve cuts inside it.
    const nearest = Math.min(...dabs.map((d) => Math.hypot(d.x - 20, d.y)));
    expect(nearest).toBeGreaterThan(3);
    expect(dabs.at(-1)!.y).toBeGreaterThan(19);
  });

  it("ignores repeated points", () => {
    const path = new StrokePath(1);
    path.add({ x: 1, y: 1 });
    expect(path.add({ x: 1, y: 1 })).toEqual([]);
  });

  it("spacing follows the diameter with a floor", () => {
    expect(dabSpacing(100)).toBe(10);
    expect(dabSpacing(1)).toBe(0.5);
  });
});

const IDENTITY = [1, 0, 0, 1] as const;

describe("dabs", () => {
  it("coverage is 1 inside the hard part, 0 outside, falling smoothly between", () => {
    expect(dabCoverage(0, 10, 0.5)).toBe(1);
    expect(dabCoverage(5, 10, 0.5)).toBe(1);
    expect(dabCoverage(7.5, 10, 0.5)).toBeCloseTo(0.5, 5);
    expect(dabCoverage(10, 10, 0.5)).toBe(0);
    // A hard brush still has a one-pixel soft edge.
    expect(dabCoverage(9.5, 10, 1)).toBeCloseTo(0.5, 5);
  });

  it("bounds cover the dab and are clamped to the image", () => {
    const style: StrokeStyle = { radius: 5, hardness: 1, opacity: 1, paint: [255], toDoc: IDENTITY };
    expect(dabBounds(10, 10, style, 100, 100)).toEqual({ x: 4, y: 4, width: 12, height: 12 });
    expect(dabBounds(0, 0, style, 100, 100)).toEqual({ x: 0, y: 0, width: 6, height: 6 });
    expect(dabBounds(-20, 0, style, 100, 100)).toBeNull();
  });

  it("a layer scaled up 2× gets dabs half as wide in its own pixels", () => {
    const style: StrokeStyle = { radius: 10, hardness: 1, opacity: 1, paint: [255], toDoc: [2, 0, 0, 2] };
    expect(dabAt(3, 0, 0, 0, style)).toBe(1);
    expect(dabAt(5, 0, 0, 0, style)).toBe(0);
  });
});

describe("referenceStroke", () => {
  it("overlapping dabs never go past the stroke's opacity", () => {
    const img = PaintImage.transparent(20, 20);
    const style: StrokeStyle = { radius: 6, hardness: 1, opacity: 0.5, paint: [255, 0, 0, 255], toDoc: IDENTITY };
    const out = referenceStroke(img, [{ x: 10, y: 10 }, { x: 10.5, y: 10 }, { x: 11, y: 10 }], style);
    const i = (10 * 20 + 10) * 4;
    expect([...out.subarray(i, i + 4)]).toEqual([128, 0, 0, 128]);
  });

  it("an eraser dab moves a mask edit toward its target", () => {
    const img = PaintImage.neutralMask(10, 10);
    const style: StrokeStyle = { radius: 3, hardness: 1, opacity: 1, paint: [0], toDoc: IDENTITY };
    const out = referenceStroke(img, [{ x: 5, y: 5 }], style);
    expect(out[5 * 10 + 5]).toBe(0);
    expect(out[0]).toBe(MASK_NEUTRAL);
  });
});

describe("PaintImage", () => {
  it("reads and writes rectangles", () => {
    const img = new PaintImage(4, 3, 1, Uint8Array.from({ length: 12 }, (_, i) => i));
    const r = { x: 1, y: 1, width: 2, height: 2 };
    expect([...img.readRect(r)]).toEqual([5, 6, 9, 10]);
    img.writeRect(r, Uint8Array.from([0, 0, 0, 0]));
    expect([...img.data]).toEqual([0, 1, 2, 3, 4, 0, 0, 7, 8, 0, 0, 11]);
    expect(img.crop({ x: 0, y: 0, width: 1, height: 3 }).data).toEqual(Uint8Array.from([0, 4, 8]));
  });

  it("rect helpers", () => {
    expect(clampRect({ x: -1.5, y: 2.2, width: 5, height: 100 }, 3, 10)).toEqual({ x: 0, y: 2, width: 3, height: 8 });
    expect(clampRect({ x: 5, y: 0, width: 1, height: 1 }, 3, 10)).toBeNull();
    expect(unionRect({ x: 0, y: 0, width: 1, height: 1 }, { x: 3, y: 3, width: 1, height: 2 })).toEqual({ x: 0, y: 0, width: 4, height: 5 });
  });
});

describe("PaintImage tiles", () => {
  it("tracks which tiles are only on the GPU, and refuses to read them", () => {
    const img = PaintImage.onGpu(300, 20, 1);
    expect(img.hasStale).toBe(true);
    expect(img.staleTiles()).toEqual([
      { x: 0, y: 0, width: 256, height: 20 },
      { x: 256, y: 0, width: 44, height: 20 },
    ]);
    expect(() => img.readRect({ x: 0, y: 0, width: 1, height: 1 })).toThrow();
    expect(img.valueAt(10, 10)).toBeUndefined();
    img.fillTile({ x: 256, y: 0, width: 44, height: 20 }, new Uint8Array(44 * 20).fill(7));
    expect(img.staleTiles({ x: 260, y: 0, width: 10, height: 10 })).toEqual([]);
    expect(img.valueAt(299, 19)).toBe(7);
    expect([...img.readRect({ x: 290, y: 0, width: 2, height: 1 })]).toEqual([7, 7]);
    img.fillTile({ x: 0, y: 0, width: 256, height: 20 }, new Uint8Array(256 * 20));
    expect(img.hasStale).toBe(false);
  });

  it("a uniform new image can be cleared on the GPU until something changes it", () => {
    expect(PaintImage.transparent(4, 4).fill).toBe(0);
    const mask = PaintImage.neutralMask(4, 4);
    expect(mask.fill).toBe(MASK_NEUTRAL);
    mask.markStale({ x: 0, y: 0, width: 1, height: 1 });
    expect(mask.fill).toBeUndefined();
  });
});
