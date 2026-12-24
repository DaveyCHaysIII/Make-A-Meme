import { describe, expect, it } from "vitest";
import { layerPassRect, PASS_MARGIN } from "../../src/render/pass-rect";

const region = { x: 0, y: 0, width: 100, height: 80 };
const layer = (x: number, y: number, width: number, height: number, rotation = 0, scale = 1) => ({
  transform: { x, y, scaleX: scale, scaleY: scale, rotation },
  width,
  height,
});

describe("layerPassRect", () => {
  it("is the layer's bounds plus a margin, in whole pixels", () => {
    expect(layerPassRect(layer(50, 40, 20, 10), region)).toEqual({
      x: 40 - PASS_MARGIN,
      y: 35 - PASS_MARGIN,
      width: 20 + 2 * PASS_MARGIN,
      height: 10 + 2 * PASS_MARGIN,
    });
  });

  it("covers a rotated layer's corners", () => {
    const r = layerPassRect(layer(50, 40, 20, 20, Math.PI / 4), region)!;
    const half = Math.SQRT2 * 10;
    expect(r.x).toBeLessThanOrEqual(50 - half - PASS_MARGIN + 1);
    expect(r.x + r.width).toBeGreaterThanOrEqual(50 + half + PASS_MARGIN - 1);
  });

  it("is clamped to the target, and null for a layer outside it", () => {
    expect(layerPassRect(layer(0, 0, 20, 20), region)).toEqual({ x: 0, y: 0, width: 10 + PASS_MARGIN, height: 10 + PASS_MARGIN });
    expect(layerPassRect(layer(500, 500, 20, 20), region)).toBeNull();
  });

  it("is in target pixels when the region starts elsewhere (the crop frame)", () => {
    expect(layerPassRect(layer(50, 40, 20, 10), { x: 30, y: 20, width: 60, height: 60 })).toEqual({
      x: 10 - PASS_MARGIN,
      y: 15 - PASS_MARGIN,
      width: 20 + 2 * PASS_MARGIN,
      height: 10 + 2 * PASS_MARGIN,
    });
  });

  it("falls back to the whole target if the bounds aren't finite", () => {
    expect(layerPassRect(layer(Number.NaN, 0, 20, 20), region)).toEqual({ x: 0, y: 0, width: 100, height: 80 });
  });
});
