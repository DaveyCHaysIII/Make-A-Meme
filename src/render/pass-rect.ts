/**
 * Where a layer can change the composite (the speed pass, M7). The compositor draws a
 * layer that covers only part of the picture inside this box, so a caption or a sticker
 * costs its own size, not the whole canvas, every frame.
 */
import type { Layer } from "../model/document";
import { layerBounds } from "../model/transform";
import type { Rect } from "../model/cutout";

/** How far past its quad a layer can draw: its anti-aliased edge reaches half a pixel. */
export const PASS_MARGIN = 2;

/**
 * The pixels of a `region`-sized target (pixel 0, 0 is canvas pixel region.x, region.y)
 * that `layer` can change, in whole pixels; null if none.
 */
export function layerPassRect(layer: Pick<Layer, "transform" | "width" | "height">, region: Rect): Rect | null {
  const b = layerBounds(layer.transform, layer.width, layer.height);
  if (![b.minX, b.minY, b.maxX, b.maxY].every(Number.isFinite)) return { x: 0, y: 0, width: region.width, height: region.height };
  const x0 = Math.max(0, Math.floor(b.minX - region.x - PASS_MARGIN));
  const y0 = Math.max(0, Math.floor(b.minY - region.y - PASS_MARGIN));
  const x1 = Math.min(region.width, Math.ceil(b.maxX - region.x + PASS_MARGIN));
  const y1 = Math.min(region.height, Math.ceil(b.maxY - region.y + PASS_MARGIN));
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/**
 * A layer whose box is at most this share of the target is drawn in its box only (one
 * copy of the box, then the layer). A bigger one is drawn over the whole target, which
 * costs about the same and needs no copy.
 */
export const BOXED_PASS_MAX_SHARE = 0.5;
