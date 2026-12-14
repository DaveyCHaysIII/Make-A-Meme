/**
 * Geometry for the Move/Transform tool. Pure functions, unit-tested.
 * All points are document coordinates unless named `local`.
 */
import { isKept } from "../model/cutout";
import type { Doc, ImageId, Layer, LayerId } from "../model/document";
import { apply, invert, layerToDoc, type Transform } from "../model/transform";

export type ScaleHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
export const SCALE_HANDLES: readonly ScaleHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/** -1 / 0 / +1 direction of a handle from the layer centre, per axis. */
export function handleDir(h: ScaleHandle): [number, number] {
  const x = h.includes("w") ? -1 : h.includes("e") ? 1 : 0;
  const y = h.includes("n") ? -1 : h.includes("s") ? 1 : 0;
  return [x, y];
}

/** Handle position in layer-local pixels. */
export function handleLocal(h: ScaleHandle, width: number, height: number): [number, number] {
  const [dx, dy] = handleDir(h);
  return [((dx + 1) / 2) * width, ((dy + 1) / 2) * height];
}

/** The four corners in document coordinates: nw, ne, se, sw. */
export function layerCorners(layer: Layer): [number, number][] {
  const m = layerToDoc(layer.transform, layer.width, layer.height);
  return [apply(m, 0, 0), apply(m, layer.width, 0), apply(m, layer.width, layer.height), apply(m, 0, layer.height)];
}

/**
 * Reads a layer's eraser mask edit (0..255, 128 = no change) at a point in layer pixels,
 * or undefined if it can't.
 */
export type MaskEditLookup = (maskId: ImageId, lx: number, ly: number) => number | undefined;

export function pointInLayer(layer: Layer, x: number, y: number, maskEdit?: MaskEditLookup): boolean {
  if (layer.transform.scaleX === 0 || layer.transform.scaleY === 0) return false;
  const [lx, ly] = apply(invert(layerToDoc(layer.transform, layer.width, layer.height)), x, y);
  if (!(lx >= 0 && ly >= 0 && lx <= layer.width && ly <= layer.height)) return false;
  // Parts hidden by a cut-out or erased don't count. This matches the compositor's mask,
  // with the cut-out's edge taken as hard.
  let kept = !layer.cutout || isKept(layer.cutout, lx, ly) ? 1 : 0;
  const edit = layer.maskId && maskEdit ? maskEdit(layer.maskId, lx, ly) : undefined;
  if (edit !== undefined) kept = Math.min(1, Math.max(0, kept + (edit - 128) / 127));
  return kept >= 0.5;
}

/** Topmost visible layer with a visible (not cut away or erased) pixel at the point. */
export function hitTestLayers(doc: Doc, x: number, y: number, maskEdit?: MaskEditLookup): LayerId | undefined {
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const l = doc.layers[i]!;
    if (l.visible && pointInLayer(l, x, y, maskEdit)) return l.id;
  }
  return undefined;
}

export function translate(t: Transform, dx: number, dy: number): Transform {
  return { ...t, x: t.x + dx, y: t.y + dy };
}

/** Smallest size (in document px) a layer can be scaled down to along an axis. */
const MIN_SIZE_PX = 2;

function clampScale(scale: number, sizePx: number): number {
  const min = MIN_SIZE_PX / Math.max(1, sizePx);
  if (Math.abs(scale) >= min) return scale;
  return scale < 0 ? -min : min;
}

/**
 * Scales a layer by dragging `handle` to `pointer`, keeping the opposite handle fixed.
 * Dragging past the opposite side flips the layer. With `keepAspect`, both axes scale by
 * the same factor.
 */
export function scaleFromHandle(
  start: Transform,
  width: number,
  height: number,
  handle: ScaleHandle,
  pointer: [number, number],
  keepAspect: boolean,
): Transform {
  const [dx, dy] = handleDir(handle);
  const toDoc = layerToDoc(start, width, height);
  const [px, py] = apply(invert(toDoc), pointer[0], pointer[1]);
  // Anchor = the opposite handle, in local px, and where it sits in the document.
  const ax = ((1 - dx) / 2) * width;
  const ay = ((1 - dy) / 2) * height;
  const anchorDoc = apply(toDoc, ax, ay);

  // Scale factors relative to the start transform, per axis.
  let fx = dx !== 0 ? (px - ax) / (dx * width) : 1;
  let fy = dy !== 0 ? (py - ay) / (dy * height) : 1;
  if (keepAspect) {
    if (dx !== 0 && dy !== 0) {
      // Project the pointer onto the diagonal through the anchor.
      const hx = dx * width;
      const hy = dy * height;
      const f = ((px - ax) * hx + (py - ay) * hy) / (hx * hx + hy * hy);
      fx = f;
      fy = f;
    } else if (dx !== 0) {
      fy = Math.abs(fx);
    } else {
      fx = Math.abs(fy);
    }
  }

  const scaleX = clampScale(start.scaleX * fx, width);
  const scaleY = clampScale(start.scaleY * fy, height);
  // Place the centre so the anchor stays where it was.
  const probe = layerToDoc({ ...start, x: 0, y: 0, scaleX, scaleY }, width, height);
  const [ox, oy] = apply(probe, ax, ay);
  return { ...start, scaleX, scaleY, x: anchorDoc[0] - ox, y: anchorDoc[1] - oy };
}

export const ROTATE_SNAP = Math.PI / 12; // 15°

/** Rotates about the layer centre by the angle the pointer swept since `from`. */
export function rotateFromPointer(
  start: Transform,
  from: [number, number],
  to: [number, number],
  snap: boolean,
): Transform {
  const a0 = Math.atan2(from[1] - start.y, from[0] - start.x);
  const a1 = Math.atan2(to[1] - start.y, to[0] - start.x);
  let rotation = start.rotation + (a1 - a0);
  if (snap) rotation = Math.round(rotation / ROTATE_SNAP) * ROTATE_SNAP;
  return { ...start, rotation: normalizeAngle(rotation) };
}

/** Wraps an angle into (-π, π]. */
export function normalizeAngle(a: number): number {
  const twoPi = Math.PI * 2;
  let r = a % twoPi;
  if (r <= -Math.PI) r += twoPi;
  if (r > Math.PI) r -= twoPi;
  return Math.abs(r) < 1e-12 ? 0 : r;
}

export function flip(t: Transform, axis: "x" | "y"): Transform {
  return axis === "x" ? { ...t, scaleX: -t.scaleX } : { ...t, scaleY: -t.scaleY };
}
