/**
 * CPU reference compositor. Slow, simple, and written to match the GPU shaders in
 * compositor.ts step for step, so tests can check the GPU output against it.
 * Not used by the app at runtime.
 */
import type { Doc, ImageId } from "../model/document";
import { apply, invert, layerToDoc } from "../model/transform";
import { compositePixel, type Rgba } from "./blend";
import type { CompositeOptions } from "./compositor";
import { referenceMask, sampleGray } from "./mask-reference";
import { PaintImage } from "./paint-image";
import { premultiply, type RgbaImage } from "./pixels";

/** Bilinear sample of a premultiplied image at normalised (u, v), clamped to the edge, like GL_LINEAR. */
function sampleLinear(img: RgbaImage, u: number, v: number): Rgba {
  const x = u * img.width - 0.5;
  const y = v * img.height - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const px = (ix: number, iy: number): Rgba => {
    const cx = Math.min(img.width - 1, Math.max(0, ix));
    const cy = Math.min(img.height - 1, Math.max(0, iy));
    const o = (cy * img.width + cx) * 4;
    const d = img.data;
    return [d[o]! / 255, d[o + 1]! / 255, d[o + 2]! / 255, d[o + 3]! / 255];
  };
  const a = px(x0, y0);
  const b = px(x0 + 1, y0);
  const c = px(x0, y0 + 1);
  const d = px(x0 + 1, y0 + 1);
  const out: Rgba = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    const top = a[i]! * (1 - fx) + b[i]! * fx;
    const bottom = c[i]! * (1 - fx) + d[i]! * fx;
    out[i] = top * (1 - fy) + bottom * fy;
  }
  return out;
}

/** Composites `doc` and returns straight-alpha RGBA, like Compositor.readPixels(). */
export function referenceComposite(
  doc: Doc,
  images: ReadonlyMap<ImageId, RgbaImage | PaintImage>,
  options: CompositeOptions = {},
): RgbaImage {
  const { width, height } = doc;
  const acc = new Float64Array(width * height * 4);

  for (const layer of doc.layers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    const straight = images.get(layer.imageId);
    if (!straight) throw new Error(`Missing image ${layer.imageId}`);
    // PaintImages are premultiplied already.
    const src = straight instanceof PaintImage ? straight : premultiply(straight);
    const editSource = layer.maskId ? images.get(layer.maskId) : undefined;
    if (layer.maskId && !(editSource instanceof PaintImage && editSource.channels === 1)) {
      throw new Error(`Missing mask edit ${layer.maskId}`);
    }
    const edit = editSource instanceof PaintImage ? editSource : undefined;
    const toLocal = invert(layerToDoc(layer.transform, layer.width, layer.height));
    const sx = Math.abs(layer.transform.scaleX);
    const sy = Math.abs(layer.transform.scaleY);
    const mask = layer.cutout ? referenceMask(layer.cutout, layer.width, layer.height) : null;
    const invertMask = layer.cutout?.invert ?? false;
    const ghost = options.ghost?.layerId === layer.id ? Math.min(1, Math.max(0, options.ghost.alpha)) : 0;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const [lx, ly] = apply(toLocal, x + 0.5, y + 0.5);
        const edge = Math.min(Math.min(lx, layer.width - lx) * sx, Math.min(ly, layer.height - ly) * sy);
        const cov = Math.min(1, Math.max(0, edge + 0.5));
        if (cov <= 0) continue;
        const s = sampleLinear(src, lx / layer.width, ly / layer.height);
        let m = mask ? sampleGray(mask, lx / layer.width, ly / layer.height) : 1;
        if (invertMask) m = 1 - m;
        if (edit) m = Math.min(1, Math.max(0, m + (sampleGray(edit, lx / layer.width, ly / layer.height) * 255 - 128) / 127));
        if (mask || edit) m += (1 - m) * ghost;
        const k = cov * m * layer.opacity;
        const o = (y * width + x) * 4;
        const dst: Rgba = [acc[o]!, acc[o + 1]!, acc[o + 2]!, acc[o + 3]!];
        const r = compositePixel(layer.blendMode, dst, [s[0] * k, s[1] * k, s[2] * k, s[3] * k]);
        acc.set(r, o);
      }
    }
  }

  const out = new Uint8Array(width * height * 4);
  for (let i = 0; i < out.length; i += 4) {
    const a = acc[i + 3]!;
    if (a > 0) {
      out[i] = Math.round(Math.min(1, acc[i]! / a) * 255);
      out[i + 1] = Math.round(Math.min(1, acc[i + 1]! / a) * 255);
      out[i + 2] = Math.round(Math.min(1, acc[i + 2]! / a) * 255);
    }
    out[i + 3] = Math.round(Math.min(1, a) * 255);
  }
  return { width, height, data: out };
}
