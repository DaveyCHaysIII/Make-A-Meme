/**
 * Per-layer colour adjustments and fun filters. Plain data: they never change a layer's
 * pixels, the compositor applies them as it draws (see src/render/adjust.ts).
 */

export interface Adjustments {
  /** -1..1, added to every channel. */
  readonly brightness: number;
  /** -1..1: below 0 flattens toward grey, above 0 steepens (up to 4×). */
  readonly contrast: number;
  /** 0..2: 0 is grey, 1 unchanged, 2 doubly saturated. */
  readonly saturation: number;
  /** Degrees, -180..180, rotating colours around the grey axis. */
  readonly hue: number;
  /** Black & white: grey whatever the saturation. */
  readonly bw: boolean;
}

export interface Filters {
  /** 0..1: more saturation and contrast, sharpening, noise and a warm cast. */
  readonly deepFry: number;
  /** 0..1: "needs more JPEG". 0 is off; higher means lower quality, encoded more times. */
  readonly jpeg: number;
  /** Levels per channel, 2..32, or 0 for off. */
  readonly posterize: number;
}

export const NEUTRAL_ADJUSTMENTS: Adjustments = Object.freeze({ brightness: 0, contrast: 0, saturation: 1, hue: 0, bw: false });
export const NO_FILTERS: Filters = Object.freeze({ deepFry: 0, jpeg: 0, posterize: 0 });

export const POSTERIZE_MIN = 2;
export const POSTERIZE_MAX = 32;

export function isNeutral(a: Adjustments | undefined): boolean {
  return (
    !a || (a.brightness === 0 && a.contrast === 0 && a.saturation === 1 && a.hue === 0 && !a.bw)
  );
}

export function hasFilters(f: Filters | undefined): boolean {
  return !!f && (f.deepFry > 0 || f.jpeg > 0 || f.posterize >= POSTERIZE_MIN);
}

/** Clamps into [lo, hi]; anything that isn't a number becomes `neutral`, not an extreme. */
const clamp = (v: number, lo: number, hi: number, neutral = lo) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : neutral);

/** Keeps every value in range (sliders and pasted values alike). */
export function clampAdjustments(a: Adjustments): Adjustments {
  return {
    brightness: clamp(a.brightness, -1, 1, 0),
    contrast: clamp(a.contrast, -1, 1, 0),
    saturation: clamp(a.saturation, 0, 2, 1),
    hue: clamp(a.hue, -180, 180, 0),
    bw: !!a.bw,
  };
}

export function clampFilters(f: Filters): Filters {
  const p = Math.round(f.posterize);
  return {
    deepFry: clamp(f.deepFry, 0, 1, 0),
    jpeg: clamp(f.jpeg, 0, 1, 0),
    posterize: !Number.isFinite(p) || p < POSTERIZE_MIN ? 0 : Math.min(POSTERIZE_MAX, p),
  };
}

/**
 * JPEG settings for a "needs more JPEG" amount: lower quality and more encode rounds as the
 * amount grows. Rounds compound the artifacts the way re-saving a meme does.
 */
export function jpegPlan(amount: number): { quality: number; rounds: number } {
  const a = clamp(amount, 0, 1);
  return { quality: 0.5 - 0.48 * a, rounds: 1 + Math.round(a * 4) };
}
