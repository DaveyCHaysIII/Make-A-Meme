/**
 * Brush dabs: the shared definitions and a CPU reference for brush.ts.
 *
 * A stroke is drawn in two steps, on the GPU and here alike:
 * 1. Every dab writes its coverage into an 8-bit stroke buffer, keeping the maximum, so
 *    overlapping dabs in one stroke never build up past the stroke's opacity.
 * 2. The image becomes base × (1 − a) + paint × a, where a = coverage × opacity.
 *
 * Dabs are round in document pixels and drawn into the layer's own pixels, so on a scaled
 * or rotated layer they are ellipses in layer space. Not used by the app at runtime.
 */
import type { Rect } from "../model/cutout";
import { clampRect } from "./paint-image";

/** Layer → document, without the translation: [a, b, d, e] as in model/transform's Affine. */
export type Linear = readonly [number, number, number, number];

export interface StrokeStyle {
  /** Brush radius in document pixels. */
  readonly radius: number;
  /** 0 (soft) .. 1 (hard). */
  readonly hardness: number;
  /** 0..1, the most a stroke can change a pixel. */
  readonly opacity: number;
  /**
   * What a fully covered pixel becomes: premultiplied RGBA bytes for a 4-channel image,
   * [value] for a mask edit.
   */
  readonly paint: readonly number[];
  readonly toDoc: Linear;
}

/** Coverage of a dab at `dist` document pixels from its centre. GLSL copy in brush.ts. */
export function dabCoverage(dist: number, radius: number, hardness: number): number {
  const r = Math.max(radius, 0.5);
  const inner = Math.max(0, Math.min(hardness * r, r - 1));
  if (dist <= inner) return 1;
  if (dist >= r) return 0;
  const t = (dist - inner) / (r - inner);
  return 1 - t * t * (3 - 2 * t);
}

/** The layer-pixel rectangle a dab can touch, clamped to the image (null if outside). */
export function dabBounds(cx: number, cy: number, style: StrokeStyle, width: number, height: number): Rect | null {
  const [a, b, d, e] = style.toDoc;
  const det = a * e - b * d;
  if (Math.abs(det) < 1e-12) return null;
  // doc → layer is the inverse; a doc-space circle of radius r maps to an ellipse whose
  // half extents are r times the lengths of that inverse's rows.
  const r = Math.max(style.radius, 0.5) + 1;
  const hw = (r * Math.hypot(e, b)) / Math.abs(det);
  const hh = (r * Math.hypot(d, a)) / Math.abs(det);
  return clampRect({ x: cx - hw, y: cy - hh, width: 2 * hw, height: 2 * hh }, width, height);
}

/** Coverage of the dab centred at (cx, cy) (layer px) at the centre of pixel (px, py). */
export function dabAt(px: number, py: number, cx: number, cy: number, style: StrokeStyle): number {
  const [a, b, d, e] = style.toDoc;
  const lx = px + 0.5 - cx;
  const ly = py + 0.5 - cy;
  return dabCoverage(Math.hypot(a * lx + b * ly, d * lx + e * ly), style.radius, style.hardness);
}

export interface ReferenceImage {
  readonly width: number;
  readonly height: number;
  readonly channels: 1 | 4;
  readonly data: Uint8Array;
}

/** Paints one stroke (dab centres in layer px) and returns the new pixels. */
export function referenceStroke(
  image: ReferenceImage,
  dabs: readonly { x: number; y: number }[],
  style: StrokeStyle,
): Uint8Array {
  const { width, height, channels } = image;
  const coverage = new Uint8Array(width * height);
  for (const dab of dabs) {
    const r = dabBounds(dab.x, dab.y, style, width, height);
    if (!r) continue;
    for (let y = r.y; y < r.y + r.height; y++) {
      for (let x = r.x; x < r.x + r.width; x++) {
        const v = Math.round(dabAt(x, y, dab.x, dab.y, style) * 255);
        const i = y * width + x;
        if (v > coverage[i]!) coverage[i] = v;
      }
    }
  }
  const out = image.data.slice();
  for (let i = 0; i < coverage.length; i++) {
    const a = (coverage[i]! / 255) * style.opacity;
    if (a <= 0) continue;
    for (let c = 0; c < channels; c++) {
      const k = i * channels + c;
      out[k] = Math.round(image.data[k]! * (1 - a) + style.paint[c]! * a);
    }
  }
  return out;
}
