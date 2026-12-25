/**
 * The `.meme` file itself (M8, ADR 10): a zip of `project.json` and PNGs. This module packs
 * and unpacks it, and turns the app's pixel sources into PNGs and back.
 *
 * PNGs are stored in the zip without compression (they're compressed already), so packing
 * and unpacking is a copy, quick enough for the main thread even with big photos.
 */
import { unzipSync, zipSync, type Zippable } from "fflate";
import type { LayerSource } from "../render/compositor";
import { PaintImage } from "../render/paint-image";

export const PROJECT_JSON = "project.json";
export const PROJECT_EXTENSION = ".meme";

/** Thrown when a file isn't a readable `.meme` at all. */
export class ProjectFileError extends Error {}

/** Packs the project's data and its PNGs into a `.meme` file. */
export function packProject(data: unknown, pngs: ReadonlyMap<string, Uint8Array>): Blob {
  const entries: Zippable = {
    [PROJECT_JSON]: [new TextEncoder().encode(JSON.stringify(data, null, 2)), { level: 6 }],
  };
  for (const [name, bytes] of pngs) entries[name] = [bytes, { level: 0 }];
  return new Blob([zipSync(entries)], { type: "application/zip" });
}

/** Unpacks a `.meme` file: the parsed `project.json`, and every other entry by name. */
export function unpackProject(bytes: Uint8Array): { data: unknown; entries: Map<string, Uint8Array> } {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new ProjectFileError("The file is damaged or isn't a Make-A-Meme project");
  }
  const json = files[PROJECT_JSON];
  if (!json) throw new ProjectFileError("The file has no project.json: it isn't a Make-A-Meme project");
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(json));
  } catch {
    throw new ProjectFileError("The project's data is damaged");
  }
  const entries = new Map<string, Uint8Array>();
  for (const [name, entry] of Object.entries(files)) if (name !== PROJECT_JSON) entries.set(name, entry);
  return { data, entries };
}

export function isProjectName(name: string): boolean {
  return name.toLowerCase().endsWith(PROJECT_EXTENSION);
}

/**
 * A layer's pixels as a PNG (straight alpha, as PNG has it). A PaintImage's CPU copy must
 * be up to date (Compositor.syncTiles) before this is called.
 */
export async function sourceToPng(source: LayerSource): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(source.width, source.height);
  const ctx = context(canvas);
  if (typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap) {
    ctx.drawImage(source, 0, 0);
  } else if (source instanceof PaintImage) {
    if (source.channels !== 4) throw new Error("A mask is saved with maskToPng");
    ctx.putImageData(new ImageData(unpremultiplied(source.data), source.width, source.height), 0, 0);
  } else {
    const img = source as Exclude<LayerSource, ImageBitmap | PaintImage>;
    ctx.putImageData(new ImageData(Uint8ClampedArray.from(img.data), img.width, img.height), 0, 0);
  }
  return toBytes(await canvas.convertToBlob({ type: "image/png" }));
}

/** An Eraser mask (1 channel) as a grey PNG: its values in red, green and blue, opaque. */
export async function maskToPng(mask: PaintImage): Promise<Uint8Array> {
  if (mask.channels !== 1) throw new Error("Not a mask");
  const rgba = new Uint8ClampedArray(mask.width * mask.height * 4);
  for (let i = 0, j = 0; i < mask.data.length; i++, j += 4) {
    const v = mask.data[i]!;
    rgba[j] = v;
    rgba[j + 1] = v;
    rgba[j + 2] = v;
    rgba[j + 3] = 255;
  }
  const canvas = new OffscreenCanvas(mask.width, mask.height);
  context(canvas).putImageData(new ImageData(rgba, mask.width, mask.height), 0, 0);
  return toBytes(await canvas.convertToBlob({ type: "image/png" }));
}

/** A layer's PNG back as a bitmap, premultiplied as layers are, without colour conversion. */
export function pngToBitmap(png: Uint8Array): Promise<ImageBitmap> {
  return createImageBitmap(new Blob([png as Uint8Array<ArrayBuffer>], { type: "image/png" }), {
    premultiplyAlpha: "premultiply",
    colorSpaceConversion: "none",
  });
}

/** A mask's PNG back as a 1-channel PaintImage (its red values). */
export async function pngToMask(png: Uint8Array): Promise<PaintImage> {
  const bitmap = await createImageBitmap(new Blob([png as Uint8Array<ArrayBuffer>], { type: "image/png" }), {
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  });
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = context(canvas);
    ctx.drawImage(bitmap, 0, 0);
    const rgba = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
    const data = new Uint8Array(bitmap.width * bitmap.height);
    for (let i = 0, j = 0; i < data.length; i++, j += 4) data[i] = rgba[j]!;
    return new PaintImage(bitmap.width, bitmap.height, 1, data);
  } finally {
    bitmap.close();
  }
}

function context(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext("2d", { colorSpace: "srgb" });
  if (!ctx) throw new Error("2D canvas unavailable");
  return ctx;
}

/** Premultiplied RGBA to straight, as PNG stores it. */
export function unpremultiplied(data: Uint8Array): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]!;
    out[i + 3] = a;
    if (a === 0) continue;
    // Whole-number maths, rounding to nearest: v * 255 / a.
    const half = a >> 1;
    out[i] = Math.floor((data[i]! * 255 + half) / a);
    out[i + 1] = Math.floor((data[i + 1]! * 255 + half) / a);
    out[i + 2] = Math.floor((data[i + 2]! * 255 + half) / a);
  }
  return out;
}

async function toBytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}
