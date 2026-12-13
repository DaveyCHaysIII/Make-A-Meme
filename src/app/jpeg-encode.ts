/**
 * "Needs more JPEG": re-encodes pixels as a low-quality JPEG a few times over, the way a
 * meme picks up artifacts each time it is saved again. Runs in a worker (jpeg-worker.ts),
 * or on the main thread where workers can't draw.
 */
import type { RgbaImage } from "../render/pixels";

export interface JpegJob {
  /** Premultiplied RGBA. Alpha is ignored: the colour is encoded as if over black. */
  readonly pixels: RgbaImage;
  readonly quality: number;
  readonly rounds: number;
}

/**
 * A message for the worker: a job (`pixels` may be left out if the worker holds
 * `pixelsKey` already), or `release` to drop the pixels it holds.
 */
export type WorkerRequest =
  | {
      readonly id: number;
      readonly pixelsKey: string;
      readonly pixels?: RgbaImage;
      readonly quality: number;
      readonly rounds: number;
    }
  | { readonly id: 0; readonly release: true };

export type WorkerReply = { id: number; bitmap: ImageBitmap } | { id: number; error: string };

/** The worker's reply when it was sent no pixels and doesn't hold the ones asked for. */
export const MISSING_PIXELS = "missing pixels";

type Canvas2D = OffscreenCanvas | HTMLCanvasElement;
type Ctx2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

function toBlob(canvas: Canvas2D, quality: number): Promise<Blob> {
  if ("convertToBlob" in canvas) return canvas.convertToBlob({ type: "image/jpeg", quality });
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("JPEG encoding failed"))), "image/jpeg", quality),
  );
}

/** Encodes the job and returns the final JPEG, decoded. */
export async function encodeJpeg(job: JpegJob, makeCanvas: (w: number, h: number) => Canvas2D): Promise<ImageBitmap> {
  const { width, height, data } = job.pixels;
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext("2d") as Ctx2D | null;
  if (!ctx) throw new Error("No 2D canvas for JPEG encoding");
  // Premultiplied colour with full alpha is the colour over black, which is what a JPEG of
  // a transparent image keeps. The compositor puts the alpha back.
  const opaque = new Uint8ClampedArray(data.length);
  opaque.set(data);
  for (let i = 3; i < opaque.length; i += 4) opaque[i] = 255;
  ctx.putImageData(new ImageData(opaque, width, height), 0, 0);
  let blob = await toBlob(canvas, job.quality);
  for (let round = 1; round < job.rounds; round++) {
    const bitmap = await createImageBitmap(blob);
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    blob = await toBlob(canvas, job.quality);
  }
  return createImageBitmap(blob);
}
