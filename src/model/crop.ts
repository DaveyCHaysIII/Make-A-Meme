/**
 * The crop frame (#102): a rectangle on the document that decides what export, copy and
 * save take. It changes nothing else (ADR 9): layers keep all their pixels, and the frame
 * can reach past the canvas, where the picture is transparent. Pure data and math.
 */
import type { Rect } from "./cutout";
import type { Doc } from "./document";
import { layerBounds } from "./transform";

export interface CropFrame {
  /** Canvas pixels, whole numbers. The frame may reach past the canvas edges. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Off: the frame keeps its place but does nothing, like a hidden layer. */
  readonly enabled: boolean;
}

/** The handles of the frame: its corners and edges, as in the Move tool. */
export type CropHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
export const CROP_HANDLES: readonly CropHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

export function canvasRect(doc: Doc): Rect {
  return { x: 0, y: 0, width: doc.width, height: doc.height };
}

/** The frame as it is, or one around the canvas (off) if the document has none yet. */
export function cropFrameOf(doc: Doc): CropFrame {
  return doc.crop ?? { ...canvasRect(doc), enabled: false };
}

/** What export, copy and save take: the frame when it's on, otherwise the canvas. */
export function outputRect(doc: Doc): Rect {
  const c = doc.crop;
  return c?.enabled ? { x: c.x, y: c.y, width: c.width, height: c.height } : canvasRect(doc);
}

/** True when the frame is on and takes something other than exactly the canvas. */
export function isCropped(doc: Doc): boolean {
  const c = doc.crop;
  return !!c?.enabled && !sameRect(c, canvasRect(doc));
}

export function sameRect(a: Rect, b: Rect): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

export function sameFrame(a: CropFrame | undefined, b: CropFrame | undefined): boolean {
  if (!a || !b) return a === b;
  return sameRect(a, b) && a.enabled === b.enabled;
}

/** Whole pixels, at least 1 and at most `maxSide` per side. */
export function clampCropSide(v: number, maxSide: number): number {
  return Number.isFinite(v) ? Math.min(maxSide, Math.max(1, Math.round(v))) : 1;
}

/**
 * The frame's rectangle while a handle is dragged from `start`. The opposite edge or corner
 * stays put; with `keepAspect` (Shift) the frame keeps its shape. A frame never turns inside
 * out: it stops at 1 pixel.
 */
export function dragCropHandle(
  start: Rect,
  handle: CropHandle,
  to: readonly [number, number],
  keepAspect: boolean,
  maxSide: number,
): Rect {
  const dx = handle.includes("w") ? -1 : handle.includes("e") ? 1 : 0;
  const dy = handle.includes("n") ? -1 : handle.includes("s") ? 1 : 0;
  // The fixed edges.
  const left = start.x;
  const right = start.x + start.width;
  const top = start.y;
  const bottom = start.y + start.height;
  let w = dx > 0 ? to[0] - left : dx < 0 ? right - to[0] : start.width;
  let h = dy > 0 ? to[1] - top : dy < 0 ? bottom - to[1] : start.height;
  w = clampCropSide(w, maxSide);
  h = clampCropSide(h, maxSide);
  if (keepAspect && start.width > 0 && start.height > 0) {
    const ratio = start.width / start.height;
    if (dx !== 0 && dy !== 0) {
      // A corner follows whichever side moved further, relative to the frame's shape.
      if (w / start.width >= h / start.height) h = w / ratio;
      else w = h * ratio;
    } else if (dx !== 0) {
      h = w / ratio;
    } else {
      w = h * ratio;
    }
    // Keep both sides inside the limits without changing the shape.
    const fit = Math.min(1, maxSide / w, maxSide / h);
    w = clampCropSide(w * fit, maxSide);
    h = clampCropSide(h * fit, maxSide);
  }
  const x = dx > 0 ? left : dx < 0 ? right - w : dx === 0 && keepAspect ? Math.round(start.x + (start.width - w) / 2) : start.x;
  const y = dy > 0 ? top : dy < 0 ? bottom - h : dy === 0 && keepAspect ? Math.round(start.y + (start.height - h) / 2) : start.y;
  return { x, y, width: w, height: h };
}

/** The frame moved by (dx, dy), in whole pixels. */
export function moveCropRect(start: Rect, dx: number, dy: number): Rect {
  return { ...start, x: Math.round(start.x + dx), y: Math.round(start.y + dy) };
}

/**
 * The part of the document the screen composites: the canvas, the frame, and the layers
 * that hang off the canvas, so you can see what dragging the frame out would take (#102).
 * Kept within half the canvas's longer side around the canvas (the frame always fits), and
 * within `maxSide`, so a layer flung far away doesn't make the screen slow.
 */
export function viewRegion(doc: Doc, maxSide: number): Rect {
  if (doc.width <= 0 || doc.height <= 0) return canvasRect(doc);
  const out = outputRect(doc);
  const frame = doc.crop;
  // Anything off the canvas grows the region in steps, so dragging a layer or the crop frame
  // past the edge doesn't make the GPU reallocate its full-size buffers on every frame (#115).
  const step = regionStep(doc);
  const lo = (v: number) => Math.min(0, Math.floor(v / step) * step);
  const hiX = (v: number) => Math.max(doc.width, doc.width + Math.ceil((v - doc.width) / step) * step);
  const hiY = (v: number) => Math.max(doc.height, doc.height + Math.ceil((v - doc.height) / step) * step);
  let minX = frame ? lo(frame.x) : 0;
  let minY = frame ? lo(frame.y) : 0;
  let maxX = frame ? hiX(frame.x + frame.width) : doc.width;
  let maxY = frame ? hiY(frame.y + frame.height) : doc.height;
  const reach = Math.ceil(Math.max(doc.width, doc.height) / 2);
  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    const b = layerBounds(layer.transform, layer.width, layer.height);
    if (![b.minX, b.minY, b.maxX, b.maxY].every(Number.isFinite)) continue;
    minX = Math.min(minX, Math.max(-reach, lo(b.minX)));
    minY = Math.min(minY, Math.max(-reach, lo(b.minY)));
    maxX = Math.max(maxX, Math.min(doc.width + reach, hiX(b.maxX)));
    maxY = Math.max(maxY, Math.min(doc.height + reach, hiY(b.maxY)));
  }
  // Too big for one texture: keep the output, and as much around it as fits.
  [minX, maxX] = fitSpan(minX, maxX, out.x, out.x + out.width, maxSide);
  [minY, maxY] = fitSpan(minY, maxY, out.y, out.y + out.height, maxSide);
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** The smallest step the screen's region grows in, when something hangs off the canvas. */
export const REGION_STEP = 64;

/**
 * How far the screen's region grows at a time past the canvas: an eighth of its longer side,
 * in whole REGION_STEPs. On a big picture shown small, 64 px is a few screen pixels, so a
 * 64 px step would still reallocate the buffers several times a second during a drag (#115).
 */
export function regionStep(doc: Doc): number {
  return Math.max(REGION_STEP, Math.ceil(Math.max(doc.width, doc.height) / 8 / REGION_STEP) * REGION_STEP);
}

/** Shrinks [lo, hi] to at most `max` long, keeping [keepLo, keepHi] inside it if that fits. */
function fitSpan(lo: number, hi: number, keepLo: number, keepHi: number, max: number): [number, number] {
  if (hi - lo <= max) return [lo, hi];
  const keep = keepHi - keepLo;
  if (keep >= max) return [keepLo, keepLo + max];
  const spare = max - keep;
  // Share what's left between both sides, giving one side more if the other has less.
  let before = Math.min(keepLo - lo, Math.floor(spare / 2));
  const after = Math.min(hi - keepHi, spare - before);
  before = Math.min(keepLo - lo, spare - after);
  return [keepLo - before, keepHi + after];
}
