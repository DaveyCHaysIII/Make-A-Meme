/**
 * Pixel storage for image layers, keyed by ImageId. Lives outside the document so the
 * document stays small and cheap to copy (see docs/adr/0002).
 */
import type { ImageId } from "../model/document";
import type { LayerSource } from "../render/compositor";
import { PaintImage } from "../render/paint-image";

let counter = 0;

export function newId(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}`;
}

export class ImageStore {
  private readonly sources = new Map<ImageId, LayerSource>();
  /** How many times each image's pixels were replaced (see replace()). */
  private readonly replaced = new Map<ImageId, number>();
  private _created = 0;

  add(source: LayerSource): ImageId {
    const id = newId("img");
    this.sources.set(id, source);
    this._created += 1;
    return id;
  }

  /**
   * Swaps an image's pixels for new ones, possibly of another size, keeping its id. Only
   * for an image no command holds yet: the text being typed redraws into one preview
   * image instead of making a new one per keystroke (#73). The GPU texture follows by
   * itself (the compositor notices the new source); revision() changes for other caches.
   */
  replace(id: ImageId, source: LayerSource): void {
    const old = this.sources.get(id);
    if (!old) return;
    if (old !== source && typeof ImageBitmap !== "undefined" && old instanceof ImageBitmap) old.close();
    this.sources.set(id, source);
    this.replaced.set(id, (this.replaced.get(id) ?? 0) + 1);
  }

  /** Changes whenever replace() gives the image new pixels. Undefined if it's gone. */
  revision(id: ImageId): number | undefined {
    return this.sources.has(id) ? (this.replaced.get(id) ?? 0) : undefined;
  }

  /** Images added since the app started, for tests. */
  get created(): number {
    return this._created;
  }

  get(id: ImageId): LayerSource | undefined {
    return this.sources.get(id);
  }

  /** Frees the pixels. Closing a bitmap releases its memory right away. */
  release(id: ImageId): void {
    const src = this.sources.get(id);
    if (src && typeof ImageBitmap !== "undefined" && src instanceof ImageBitmap) src.close();
    this.sources.delete(id);
    this.replaced.delete(id);
  }

  get size(): number {
    return this.sources.size;
  }

  /** Whether the store has pixels for `id`. */
  has(id: ImageId): boolean {
    return this.sources.has(id);
  }

  /**
   * Images in the store that none of `holders` holds: leaked (#73). Only the leak check in
   * the tests uses this; nothing frees images by it.
   */
  unreferenced(holders: ReadonlySet<ImageId>): ImageId[] {
    return [...this.sources.keys()].filter((id) => !holders.has(id));
  }
}

/** Longest side we accept; larger images are scaled down on import. */
export const MAX_IMPORT_SIDE = 8192;

/**
 * Decodes an image file into a premultiplied ImageBitmap, honouring EXIF orientation
 * and scaling it down if either side exceeds `maxSide`.
 */
export async function decodeImage(blob: Blob, maxSide: number): Promise<ImageBitmap> {
  const options: ImageBitmapOptions = {
    premultiplyAlpha: "premultiply",
    imageOrientation: "from-image",
    colorSpaceConversion: "default",
  };
  return fitWithin(await createImageBitmap(blob, options), maxSide);
}

/** Straight-alpha pixels (pasted from the clipboard) as a bitmap, like decodeImage. */
export async function decodePixels(pixels: ImageData, maxSide: number): Promise<ImageBitmap> {
  return fitWithin(await createImageBitmap(pixels, { premultiplyAlpha: "premultiply" }), maxSide);
}

async function fitWithin(bitmap: ImageBitmap, maxSide: number): Promise<ImageBitmap> {
  const longest = Math.max(bitmap.width, bitmap.height);
  if (longest <= maxSide) return bitmap;

  // Scale the decoded bitmap rather than decoding the file a second time.
  const k = maxSide / longest;
  try {
    return await createImageBitmap(bitmap, {
      premultiplyAlpha: "premultiply",
      resizeWidth: Math.max(1, Math.round(bitmap.width * k)),
      resizeHeight: Math.max(1, Math.round(bitmap.height * k)),
      resizeQuality: "high",
    });
  } finally {
    bitmap.close();
  }
}

/** Copies the `rect` part of an image (whole pixels). Bitmaps stay premultiplied. */
export async function cropSource(
  source: LayerSource,
  rect: { x: number; y: number; width: number; height: number },
): Promise<LayerSource> {
  if (source instanceof PaintImage) return source.crop(rect);
  if (typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap) {
    return createImageBitmap(source, rect.x, rect.y, rect.width, rect.height, { premultiplyAlpha: "premultiply" });
  }
  const img = source as Exclude<LayerSource, ImageBitmap | PaintImage>;
  const data = new Uint8Array(rect.width * rect.height * 4);
  for (let y = 0; y < rect.height; y++) {
    const from = ((rect.y + y) * img.width + rect.x) * 4;
    data.set(img.data.subarray(from, from + rect.width * 4), y * rect.width * 4);
  }
  return { width: rect.width, height: rect.height, data };
}
