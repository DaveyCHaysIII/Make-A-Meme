/**
 * Pixels that the brush and eraser can change. The GPU texture the compositor draws from is
 * the working copy; this CPU copy is updated after every stroke, so undo can read the
 * pixels before a stroke and the texture can be rebuilt after the graphics context is lost.
 *
 * - 4 channels: premultiplied RGBA, the pixels of a painted image layer.
 * - 1 channel: a mask edit (see MASK_NEUTRAL), painted by the eraser.
 *
 * Rows run top to bottom. No GL here.
 */
import type { Rect } from "../model/cutout";

/** A mask edit value that leaves the cut-out as it is. Below it hides, above it shows. */
export const MASK_NEUTRAL = 128;

export class PaintImage {
  readonly data: Uint8Array;

  constructor(
    readonly width: number,
    readonly height: number,
    readonly channels: 1 | 4,
    data?: Uint8Array,
  ) {
    const size = width * height * channels;
    if (data && data.length !== size) throw new Error("PaintImage data has the wrong size");
    this.data = data ?? new Uint8Array(size);
  }

  /** A transparent RGBA image. */
  static transparent(width: number, height: number): PaintImage {
    return new PaintImage(width, height, 4);
  }

  /** A mask edit that changes nothing. */
  static neutralMask(width: number, height: number): PaintImage {
    const img = new PaintImage(width, height, 1);
    img.data.fill(MASK_NEUTRAL);
    return img;
  }

  /** Copies the pixels inside `rect` (which must lie inside the image). */
  readRect(rect: Rect): Uint8Array {
    const { channels: c } = this;
    const out = new Uint8Array(rect.width * rect.height * c);
    for (let y = 0; y < rect.height; y++) {
      const from = ((rect.y + y) * this.width + rect.x) * c;
      out.set(this.data.subarray(from, from + rect.width * c), y * rect.width * c);
    }
    return out;
  }

  writeRect(rect: Rect, pixels: Uint8Array): void {
    const { channels: c } = this;
    if (pixels.length !== rect.width * rect.height * c) throw new Error("Patch has the wrong size");
    for (let y = 0; y < rect.height; y++) {
      this.data.set(pixels.subarray(y * rect.width * c, (y + 1) * rect.width * c), ((rect.y + y) * this.width + rect.x) * c);
    }
  }

  /** A copy of `rect` as a new image. */
  crop(rect: Rect): PaintImage {
    return new PaintImage(rect.width, rect.height, this.channels, this.readRect(rect));
  }

  clone(): PaintImage {
    return new PaintImage(this.width, this.height, this.channels, this.data.slice());
  }
}

/** Clamps a rectangle to an image of `width` × `height`, or returns null if nothing is left. */
export function clampRect(r: Rect, width: number, height: number): Rect | null {
  const x0 = Math.max(0, Math.floor(r.x));
  const y0 = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(width, Math.ceil(r.x + r.width));
  const y1 = Math.min(height, Math.ceil(r.y + r.height));
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

export function unionRect(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}
