/**
 * Pixels that the brush and eraser can change.
 *
 * The GPU texture the compositor draws from is the working copy. The CPU copy here lags
 * behind it: it is split into tiles, and a tile is marked stale when the GPU changes it (a
 * stroke, or a copy made on the GPU). Stale tiles are read back when they are needed (the
 * pixels under a stroke, for undo) or a few at a time when the app is idle, so no stroke
 * has to wait for a whole image to come back from the GPU. The CPU copy rebuilds the texture
 * after the graphics context is lost.
 *
 * - 4 channels: premultiplied RGBA, the pixels of a painted image layer.
 * - 1 channel: a mask edit (see MASK_NEUTRAL), painted by the eraser.
 *
 * Rows run top to bottom. No GL here.
 */
import type { Rect } from "../model/cutout";

/** A mask edit value that leaves the cut-out as it is. Below it hides, above it shows. */
export const MASK_NEUTRAL = 128;

/** Side of a CPU-copy tile, in pixels. */
export const TILE = 256;

export class PaintImage {
  readonly data: Uint8Array;
  readonly tilesX: number;
  readonly tilesY: number;
  /** 1 where the CPU copy is out of date and the GPU copy holds the pixels. */
  private readonly stale: Uint8Array;
  private staleCount = 0;
  /**
   * Set while every pixel still has this one value (a new transparent image or a neutral
   * mask), so the GPU copy can be cleared instead of uploaded.
   */
  private _fill: number | undefined;
  private _revision = 0;

  constructor(
    readonly width: number,
    readonly height: number,
    readonly channels: 1 | 4,
    data?: Uint8Array,
  ) {
    const size = width * height * channels;
    if (data && data.length !== size) throw new Error("PaintImage data has the wrong size");
    this.data = data ?? new Uint8Array(size);
    this.tilesX = Math.ceil(width / TILE);
    this.tilesY = Math.ceil(height / TILE);
    this.stale = new Uint8Array(this.tilesX * this.tilesY);
  }

  /** A transparent RGBA image. */
  static transparent(width: number, height: number): PaintImage {
    const img = new PaintImage(width, height, 4);
    img._fill = 0;
    return img;
  }

  /** A mask edit that changes nothing. */
  static neutralMask(width: number, height: number): PaintImage {
    const img = new PaintImage(width, height, 1);
    img.data.fill(MASK_NEUTRAL);
    img._fill = MASK_NEUTRAL;
    return img;
  }

  /** An image whose pixels are on the GPU only, until they are read back. */
  static onGpu(width: number, height: number, channels: 1 | 4): PaintImage {
    const img = new PaintImage(width, height, channels);
    img.markStale({ x: 0, y: 0, width, height });
    return img;
  }

  /** The value every pixel has, while the image is still uniform. */
  get fill(): number | undefined {
    return this._fill;
  }

  /** Goes up whenever the pixels change, so caches made from them (JPEG-ify) know to redo. */
  get revision(): number {
    return this._revision;
  }

  get hasStale(): boolean {
    return this.staleCount > 0;
  }

  /** Marks the tiles under `rect` as changed on the GPU. */
  markStale(rect: Rect): void {
    this._fill = undefined;
    this._revision++;
    this.forTiles(rect, (i) => {
      if (this.stale[i]) return;
      this.stale[i] = 1;
      this.staleCount++;
    });
  }

  /** Forgets that tiles were stale (their GPU copy is gone, e.g. after a context loss). */
  clearStale(): void {
    this.stale.fill(0);
    this.staleCount = 0;
  }

  /** The stale tiles under `rect` (all of them without one), clamped to the image. */
  staleTiles(rect?: Rect, max = Infinity): Rect[] {
    const out: Rect[] = [];
    if (!this.staleCount) return out;
    this.forTiles(rect ?? { x: 0, y: 0, width: this.width, height: this.height }, (i, tile) => {
      if (this.stale[i] && out.length < max) out.push(tile);
    });
    return out;
  }

  /** Stores pixels read back from the GPU for one tile. */
  fillTile(tile: Rect, pixels: Uint8Array): void {
    this.copyIn(tile, pixels);
    const i = Math.floor(tile.y / TILE) * this.tilesX + Math.floor(tile.x / TILE);
    if (this.stale[i]) {
      this.stale[i] = 0;
      this.staleCount--;
    }
  }

  /** Copies the pixels inside `rect`. The tiles under it must not be stale. */
  readRect(rect: Rect): Uint8Array {
    this.assertFresh(rect);
    const { channels: c } = this;
    const out = new Uint8Array(rect.width * rect.height * c);
    for (let y = 0; y < rect.height; y++) {
      const from = ((rect.y + y) * this.width + rect.x) * c;
      out.set(this.data.subarray(from, from + rect.width * c), y * rect.width * c);
    }
    return out;
  }

  /** Writes pixels inside `rect`. The tiles under it must not be stale. */
  writeRect(rect: Rect, pixels: Uint8Array): void {
    this.assertFresh(rect);
    this._fill = undefined;
    this._revision++;
    this.copyIn(rect, pixels);
  }

  /** A copy of `rect` as a new image. The tiles under it must not be stale. */
  crop(rect: Rect): PaintImage {
    return new PaintImage(rect.width, rect.height, this.channels, this.readRect(rect));
  }

  /** The value of one pixel's first channel, or undefined if its tile is stale. */
  valueAt(x: number, y: number): number | undefined {
    const px = Math.floor(x);
    const py = Math.floor(y);
    if (px < 0 || py < 0 || px >= this.width || py >= this.height) return undefined;
    if (this.stale[Math.floor(py / TILE) * this.tilesX + Math.floor(px / TILE)]) return undefined;
    return this.data[(py * this.width + px) * this.channels];
  }

  private copyIn(rect: Rect, pixels: Uint8Array): void {
    const { channels: c } = this;
    if (pixels.length !== rect.width * rect.height * c) throw new Error("Patch has the wrong size");
    for (let y = 0; y < rect.height; y++) {
      this.data.set(pixels.subarray(y * rect.width * c, (y + 1) * rect.width * c), ((rect.y + y) * this.width + rect.x) * c);
    }
  }

  private assertFresh(rect: Rect): void {
    if (this.staleTiles(rect, 1).length) throw new Error("PaintImage: pixels are still on the GPU");
  }

  private forTiles(rect: Rect, fn: (index: number, tile: Rect) => void): void {
    const r = clampRect(rect, this.width, this.height);
    if (!r) return;
    for (let ty = Math.floor(r.y / TILE); ty * TILE < r.y + r.height; ty++) {
      for (let tx = Math.floor(r.x / TILE); tx * TILE < r.x + r.width; tx++) {
        const x = tx * TILE;
        const y = ty * TILE;
        fn(ty * this.tilesX + tx, { x, y, width: Math.min(TILE, this.width - x), height: Math.min(TILE, this.height - y) });
      }
    }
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
