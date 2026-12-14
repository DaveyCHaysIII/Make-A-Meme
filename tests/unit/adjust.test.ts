import { describe, expect, it } from "vitest";
import {
  clampAdjustments,
  clampFilters,
  hasFilters,
  isNeutral,
  jpegPlan,
  NEUTRAL_ADJUSTMENTS,
  NO_FILTERS,
  type Adjustments,
  type Filters,
} from "../../src/model/adjust";
import { adjustPixel, contrastFactor, hueMatrix, pixelNoise, type Rgb } from "../../src/render/adjust";

const px = (color: Rgb, neighbours: Rgb = color, noise = 0.5) => ({ color, neighbours, noise });
const adj = (a: Partial<Adjustments>): Adjustments => ({ ...NEUTRAL_ADJUSTMENTS, ...a });
const fil = (f: Partial<Filters>): Filters => ({ ...NO_FILTERS, ...f });
const close = (a: Rgb, b: Rgb, eps = 1e-6) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, -Math.log10(eps)));

describe("adjustment model", () => {
  it("knows when nothing changes", () => {
    expect(isNeutral(undefined)).toBe(true);
    expect(isNeutral(NEUTRAL_ADJUSTMENTS)).toBe(true);
    expect(isNeutral(adj({ hue: 10 }))).toBe(false);
    expect(isNeutral(adj({ bw: true }))).toBe(false);
    expect(hasFilters(undefined)).toBe(false);
    expect(hasFilters(NO_FILTERS)).toBe(false);
    expect(hasFilters(fil({ posterize: 1 }))).toBe(false);
    expect(hasFilters(fil({ posterize: 4 }))).toBe(true);
    expect(hasFilters(fil({ jpeg: 0.1 }))).toBe(true);
  });

  it("clamps values into range", () => {
    expect(clampAdjustments({ brightness: 5, contrast: -5, saturation: 9, hue: 400, bw: false })).toEqual({
      brightness: 1,
      contrast: -1,
      saturation: 2,
      hue: 180,
      bw: false,
    });
    expect(clampFilters({ deepFry: 2, jpeg: -1, posterize: 1 })).toEqual({ deepFry: 1, jpeg: 0, posterize: 0 });
    expect(clampFilters({ deepFry: 0, jpeg: 0, posterize: 99.4 }).posterize).toBe(32);
    expect(clampFilters({ deepFry: 0, jpeg: 0, posterize: 3.6 }).posterize).toBe(4);
  });

  it("turns values that aren't numbers into neutral ones, not extremes", () => {
    expect(clampAdjustments({ brightness: NaN, contrast: NaN, saturation: NaN, hue: Infinity, bw: false })).toEqual(NEUTRAL_ADJUSTMENTS);
    expect(clampFilters({ deepFry: NaN, jpeg: NaN, posterize: NaN })).toEqual(NO_FILTERS);
  });

  it("makes JPEG worse as the amount grows", () => {
    const low = jpegPlan(0.1);
    const high = jpegPlan(1);
    expect(high.quality).toBeLessThan(low.quality);
    expect(high.rounds).toBeGreaterThan(low.rounds);
    expect(high.quality).toBeGreaterThan(0);
  });
});

describe("adjustPixel", () => {
  const c: Rgb = [0.8, 0.4, 0.2];

  it("leaves pixels alone when neutral", () => {
    close(adjustPixel(px(c), NEUTRAL_ADJUSTMENTS, NO_FILTERS), c);
  });

  it("brightens and darkens, clamped", () => {
    close(adjustPixel(px(c), adj({ brightness: 0.1 }), NO_FILTERS), [0.9, 0.5, 0.3]);
    close(adjustPixel(px(c), adj({ brightness: 1 }), NO_FILTERS), [1, 1, 1]);
    close(adjustPixel(px(c), adj({ brightness: -1 }), NO_FILTERS), [0, 0, 0]);
  });

  it("contrast spreads around mid-grey", () => {
    expect(contrastFactor(0)).toBe(1);
    expect(contrastFactor(-1)).toBe(0);
    expect(contrastFactor(1)).toBe(4);
    close(adjustPixel(px(c), adj({ contrast: -1 }), NO_FILTERS), [0.5, 0.5, 0.5]);
    close(adjustPixel(px([0.6, 0.5, 0.4]), adj({ contrast: 1 / 3 }), NO_FILTERS), [0.7, 0.5, 0.3]);
  });

  it("saturation 0 and black & white give the same grey", () => {
    const grey = adjustPixel(px(c), adj({ saturation: 0 }), NO_FILTERS);
    expect(grey[0]).toBeCloseTo(grey[1]);
    expect(grey[1]).toBeCloseTo(grey[2]);
    close(adjustPixel(px(c), adj({ bw: true, saturation: 2 }), NO_FILTERS), grey);
  });

  it("hue rotation keeps greys and turns full circle", () => {
    close(adjustPixel(px([0.3, 0.3, 0.3]), adj({ hue: 77 }), NO_FILTERS), [0.3, 0.3, 0.3], 1e-3);
    const m = hueMatrix(0);
    close([m[0]!, m[4]!, m[8]!], [1, 1, 1], 1e-3);
    const red = adjustPixel(px([1, 0, 0]), adj({ hue: 120 }), NO_FILTERS);
    // Red turns green-ish.
    expect(red[1]).toBeGreaterThan(red[0]);
    expect(red[1]).toBeGreaterThan(red[2]);
  });

  it("posterizes to n levels", () => {
    const out = adjustPixel(px([0.1, 0.45, 0.9]), NEUTRAL_ADJUSTMENTS, fil({ posterize: 2 }));
    expect(out).toEqual([0, 0, 1]);
    const four = adjustPixel(px([0.2, 0.5, 0.8]), NEUTRAL_ADJUSTMENTS, fil({ posterize: 4 }));
    for (const v of four) expect([0, 1 / 3, 2 / 3, 1].some((l) => Math.abs(l - v) < 1e-9)).toBe(true);
  });

  it("deep-fry sharpens edges, saturates, warms and adds noise", () => {
    const flat = adjustPixel(px([0.5, 0.45, 0.4]), NEUTRAL_ADJUSTMENTS, fil({ deepFry: 1 }));
    // Warm: more red than blue, further apart than before.
    expect(flat[0] - flat[2]).toBeGreaterThan(0.1);
    const edge = adjustPixel(px([0.6, 0.6, 0.6], [0.4, 0.4, 0.4]), NEUTRAL_ADJUSTMENTS, fil({ deepFry: 0.3 }));
    const noEdge = adjustPixel(px([0.6, 0.6, 0.6]), NEUTRAL_ADJUSTMENTS, fil({ deepFry: 0.3 }));
    expect(edge[1]).toBeGreaterThan(noEdge[1]);
    const a = adjustPixel(px([0.5, 0.5, 0.5], undefined, 0), NEUTRAL_ADJUSTMENTS, fil({ deepFry: 0.5 }));
    const b = adjustPixel(px([0.5, 0.5, 0.5], undefined, 1), NEUTRAL_ADJUSTMENTS, fil({ deepFry: 0.5 }));
    expect(b[1] - a[1]).toBeCloseTo(0.15);
  });

  it("noise is a stable hash of the pixel", () => {
    expect(pixelNoise(3.2, 4.9)).toBe(pixelNoise(3.7, 4.1));
    const values = new Set<number>();
    for (let i = 0; i < 100; i++) {
      const n = pixelNoise(i, i * 7);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(1);
      values.add(Math.round(n * 10));
    }
    expect(values.size).toBeGreaterThan(6);
    expect(pixelNoise(-5, -9)).toBeGreaterThanOrEqual(0);
  });
});
