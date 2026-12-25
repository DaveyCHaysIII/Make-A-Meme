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
 * The part of the document the screen composites: the canvas, and the layers that hang off
 * it, so you can see what dragging the frame out would take (#102). Kept within half the
 * canvas's longer side around the canvas, except where the crop frame takes in a layer
 * further out, and within `maxSide`, so a layer flung far away doesn't make the screen slow.
 *
 * The frame itself doesn't widen it: past the layers there is nothing but transparency,
 * which the screen draws without a composite. If the frame counted, every step of a drag
 * out past the canvas would resize the GPU's canvas-sized buffers and composite every
 * layer again. Everything grows in steps of REGION_STEP for the same reason.
 */
export function viewRegion(doc: Doc, maxSide: number): Rect {
  if (doc.width <= 0 || doc.height <= 0) return canvasRect(doc);
  const frame = doc.crop;
  const region: Bounds = { minX: 0, minY: 0, maxX: doc.width, maxY: doc.height };
  const reach = Math.ceil(Math.max(doc.width, doc.height) / 2);
  const near: Bounds = { minX: -reach, minY: -reach, maxX: doc.width + reach, maxY: doc.height + reach };
  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    const b = layerBounds(layer.transform, layer.width, layer.height);
    if (![b.minX, b.minY, b.maxX, b.maxY].every(Number.isFinite)) continue;
    const stepped = stepOut(b, doc.width, doc.height);
    // Towards it, as far as the reach.
    region.minX = Math.min(region.minX, Math.max(near.minX, stepped.minX));
    region.minY = Math.min(region.minY, Math.max(near.minY, stepped.minY));
    region.maxX = Math.max(region.maxX, Math.min(near.maxX, stepped.maxX));
    region.maxY = Math.max(region.maxY, Math.min(near.maxY, stepped.maxY));
    // What the frame takes of a layer further out than that, so the screen shows it too.
    // (In steps too: the part changes with every step of a drag across the layer.)
    const taken = frame && overlap(b, { minX: frame.x, minY: frame.y, maxX: frame.x + frame.width, maxY: frame.y + frame.height });
    if (taken) {
      const t = stepOut(taken, doc.width, doc.height);
      if (taken.minX < near.minX) region.minX = Math.min(region.minX, t.minX);
      if (taken.minY < near.minY) region.minY = Math.min(region.minY, t.minY);
      if (taken.maxX > near.maxX) region.maxX = Math.max(region.maxX, t.maxX);
      if (taken.maxY > near.maxY) region.maxY = Math.max(region.maxY, t.maxY);
    }
  }
  let { minX, minY, maxX, maxY } = region;
  // Too big for one texture: keep what export takes (the part of it with anything in it,
  // or else the canvas), and as much around it as fits.
  const out = outputRect(doc);
  [minX, maxX] = fitSpan(minX, maxX, ...keepSpan(minX, maxX, out.x, out.x + out.width, doc.width), maxSide);
  [minY, maxY] = fitSpan(minY, maxY, ...keepSpan(minY, maxY, out.y, out.y + out.height, doc.height), maxSide);
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * `b` rounded out to whole steps of REGION_STEP from the canvas's edges: from its left and
 * top edges towards the left and top, from its right and bottom edges towards the right and
 * bottom, so a layer just inside the canvas doesn't widen it.
 */
function stepOut(b: Bounds, width: number, height: number): Bounds {
  return {
    minX: Math.floor(b.minX / REGION_STEP) * REGION_STEP,
    minY: Math.floor(b.minY / REGION_STEP) * REGION_STEP,
    maxX: width + Math.ceil((b.maxX - width) / REGION_STEP) * REGION_STEP,
    maxY: height + Math.ceil((b.maxY - height) / REGION_STEP) * REGION_STEP,
  };
}

/** The part of `a` inside `b`, or null if they don't overlap. */
function overlap(a: Bounds, b: Bounds): Bounds | null {
  const r = { minX: Math.max(a.minX, b.minX), minY: Math.max(a.minY, b.minY), maxX: Math.min(a.maxX, b.maxX), maxY: Math.min(a.maxY, b.maxY) };
  return r.minX < r.maxX && r.minY < r.maxY ? r : null;
}

/**
 * The part of [outLo, outHi] inside [lo, hi], rounded out to steps of REGION_STEP so a frame
 * dragged a pixel at a time doesn't move the region every frame; the canvas [0, canvasSide]
 * if there is none.
 */
function keepSpan(lo: number, hi: number, outLo: number, outHi: number, canvasSide: number): [number, number] {
  const a = Math.max(lo, Math.floor(outLo / REGION_STEP) * REGION_STEP);
  const b = Math.min(hi, Math.ceil(outHi / REGION_STEP) * REGION_STEP);
  return a < b && outLo < hi && outHi > lo ? [a, b] : [0, canvasSide];
}

/** Layers hanging off the canvas grow the screen's region in steps of this many pixels. */
export const REGION_STEP = 64;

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
