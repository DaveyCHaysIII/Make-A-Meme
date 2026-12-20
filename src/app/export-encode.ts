/**
 * Encoding the finished meme as PNG or JPEG, for saving and for the browser's clipboard.
 * Pure functions, run in a worker (export-worker.ts) or on the main thread as a fallback.
 *
 * A fully opaque meme (most of them) is encoded by the browser's canvas, which is fast and
 * exact when nothing is transparent. Anything with transparency goes through our own PNG
 * encoder (zlib via CompressionStream), which writes the composite's exact straight-alpha
 * pixels: a canvas round trip would premultiply them and lose the colour of nearly
 * transparent pixels. It is about three times slower on a 4K image of noise.
 */
import type { RgbaImage } from "../render/pixels";

export type ExportFormat = "png" | "jpeg";

/** JPEG quality for saved memes (owner's decision, #66). */
export const JPEG_QUALITY = 0.9;

/** The format a file name asks for: JPEG for .jpg or .jpeg, PNG otherwise. */
export function formatOfName(name: string): ExportFormat {
  return /\.jpe?g$/i.test(name) ? "jpeg" : "png";
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array, crc = 0xffffffff): number {
  let c = crc;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return c;
}

function chunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, (crc32(out.subarray(4, 8 + data.length)) ^ 0xffffffff) >>> 0);
  return out;
}

/**
 * The image's rows with PNG filter 1 (Sub): each byte minus the one 4 to its left. It
 * shrinks photos and flat meme colours alike, and costs one pass.
 */
export function filterRows(img: RgbaImage): Uint8Array<ArrayBuffer> {
  const { width, height, data } = img;
  const stride = width * 4;
  const out = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const src = y * stride;
    const dst = y * (stride + 1);
    out[dst] = 1;
    for (let i = 0; i < 4 && i < stride; i++) out[dst + 1 + i] = data[src + i]!;
    for (let i = 4; i < stride; i++) out[dst + 1 + i] = (data[src + i]! - data[src + i - 4]!) & 0xff;
  }
  return out;
}

async function zlib(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** A PNG of straight-alpha RGBA pixels, 8 bits per channel. */
export async function encodePng(img: RgbaImage): Promise<Blob> {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, img.width);
  view.setUint32(4, img.height);
  header.set([8, 6, 0, 0, 0], 8); // 8-bit, RGBA, deflate, adaptive filtering, no interlace
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = await zlib(filterRows(img));
  return new Blob([signature, chunk("IHDR", header), chunk("IDAT", idat), chunk("IEND", new Uint8Array(0))], {
    type: "image/png",
  });
}

/** The image over white, fully opaque: what a JPEG keeps of a transparent meme. */
export function flattenOnWhite(img: RgbaImage): Uint8ClampedArray<ArrayBuffer> {
  const { data } = img;
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]!;
    const k = 255 - a;
    out[i] = (data[i]! * a + 255 * k + 127) / 255;
    out[i + 1] = (data[i + 1]! * a + 255 * k + 127) / 255;
    out[i + 2] = (data[i + 2]! * a + 255 * k + 127) / 255;
    out[i + 3] = 255;
  }
  return out;
}

type Canvas2D = OffscreenCanvas | HTMLCanvasElement;
export type MakeCanvas = (w: number, h: number) => Canvas2D;

/** Whether every pixel is fully opaque. */
export function isOpaque(img: RgbaImage): boolean {
  const { data } = img;
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false;
  return true;
}

/** Encodes opaque pixels with the browser's canvas encoder. */
async function encodeOnCanvas(
  pixels: Uint8ClampedArray<ArrayBuffer>,
  width: number,
  height: number,
  type: "image/png" | "image/jpeg",
  makeCanvas: MakeCanvas,
  quality?: number,
): Promise<Blob> {
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
  if (!ctx) throw new Error("No 2D canvas for encoding");
  ctx.putImageData(new ImageData(pixels, width, height), 0, 0);
  if ("convertToBlob" in canvas) return canvas.convertToBlob({ type, ...(quality === undefined ? {} : { quality }) });
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Encoding failed"))), type, quality),
  );
}

/** A PNG of the image: the canvas's encoder when it is opaque, ours when it isn't. */
export function encodePngFast(img: RgbaImage, makeCanvas: MakeCanvas): Promise<Blob> {
  // Opaque pixels are unchanged by flattening; it just makes the canvas's own copy.
  if (isOpaque(img)) return encodeOnCanvas(flattenOnWhite(img), img.width, img.height, "image/png", makeCanvas);
  return encodePng(img);
}

/** A JPEG of the image over white, at `quality` (0–1). */
export function encodeJpeg(img: RgbaImage, quality: number, makeCanvas: MakeCanvas): Promise<Blob> {
  return encodeOnCanvas(flattenOnWhite(img), img.width, img.height, "image/jpeg", makeCanvas, quality);
}

/** A message for the export worker, and its reply. */
export interface ExportRequest {
  readonly id: number;
  readonly format: ExportFormat;
  readonly pixels: RgbaImage;
}
export type ExportReply = { id: number; blob: Blob } | { id: number; error: string };
