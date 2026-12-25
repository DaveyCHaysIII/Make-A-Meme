/**
 * Ctrl+C on a layer (#119) puts a picture of it on the system clipboard and keeps the layer
 * itself here. Ctrl+V pastes the layer back only while the clipboard still holds that picture:
 * a signature of it, taken when it was copied, is compared with what Ctrl+V finds.
 *
 * The picture can come back changed a little. Windows may drop alpha, round colours or
 * premultiply. So only pixels that were fully opaque are compared, within a small tolerance.
 */
import type { RgbaImage } from "../render/pixels";

/** How many pixels across and down are sampled. */
const GRID = 8;
/** How far a sampled colour channel may drift on the round trip. */
const TOLERANCE = 3;

export interface PictureSignature {
  readonly width: number;
  readonly height: number;
  /** [index into the pixels, r, g, b] for each sampled pixel that was fully opaque. */
  readonly samples: readonly (readonly [number, number, number, number])[];
}

export function signatureOf(image: RgbaImage): PictureSignature {
  const { width, height, data } = image;
  const samples: [number, number, number, number][] = [];
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const x = Math.min(width - 1, Math.floor(((i + 0.5) * width) / GRID));
      const y = Math.min(height - 1, Math.floor(((j + 0.5) * height) / GRID));
      const p = (y * width + x) * 4;
      if (data[p + 3] === 255) samples.push([p, data[p]!, data[p + 1]!, data[p + 2]!]);
    }
  }
  return { width, height, samples };
}

/** True if `image` looks like the picture `sig` was taken of. */
export function matchesSignature(sig: PictureSignature, image: RgbaImage): boolean {
  if (image.width !== sig.width || image.height !== sig.height) return false;
  return sig.samples.every(([p, r, g, b]) => {
    const d = image.data;
    return Math.abs(d[p]! - r) <= TOLERANCE && Math.abs(d[p + 1]! - g) <= TOLERANCE && Math.abs(d[p + 2]! - b) <= TOLERANCE;
  });
}
