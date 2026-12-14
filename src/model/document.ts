/**
 * The document model: plain, immutable data. No DOM, no WebGL, no platform code.
 *
 * Pixel data is not stored here. An ImageLayer refers to its pixels by `imageId`;
 * the pixels live in an image store owned by the app (see src/app/images.ts).
 */
import type { Adjustments, Filters } from "./adjust";
import type { Cutout } from "./cutout";
import type { Transform } from "./transform";

export type LayerId = string;
export type ImageId = string;

export const BLEND_MODES = ["normal", "multiply", "screen", "overlay"] as const;
export type BlendMode = (typeof BLEND_MODES)[number];

interface LayerBase {
  readonly id: LayerId;
  readonly name: string;
  readonly visible: boolean;
  /** 0..1 */
  readonly opacity: number;
  readonly blendMode: BlendMode;
  readonly transform: Transform;
}

export interface ImageLayer extends LayerBase {
  readonly kind: "image";
  readonly imageId: ImageId;
  /** Size of the source pixels. */
  readonly width: number;
  readonly height: number;
  /** Scissors cut-out: hides part of the layer without changing its pixels. */
  readonly cutout?: Cutout;
  /**
   * Eraser edits to the mask: a 1-channel image the size of the layer, where 128 leaves
   * the cut-out as it is, lower values hide and higher values show.
   */
  readonly maskId?: ImageId;
  /** The Files panel entry this layer was placed from, if any. */
  readonly fileId?: string;
  /** Colour adjustments, applied as the layer is drawn. */
  readonly adjust?: Adjustments;
  /** Fun filters (deep-fry, JPEG-ify, posterize), applied as the layer is drawn. */
  readonly filters?: Filters;
}

export type Layer = ImageLayer;

export interface Doc {
  /** 0 x 0 until the first image is placed. */
  readonly width: number;
  readonly height: number;
  /** Bottom to top. */
  readonly layers: readonly Layer[];
}

export const EMPTY_DOC: Doc = Object.freeze({ width: 0, height: 0, layers: Object.freeze([]) as readonly Layer[] });

export function isEmpty(doc: Doc): boolean {
  return doc.width === 0 || doc.height === 0;
}

export function findLayer(doc: Doc, id: LayerId): Layer | undefined {
  return doc.layers.find((l) => l.id === id);
}

export function layerIndex(doc: Doc, id: LayerId): number {
  return doc.layers.findIndex((l) => l.id === id);
}

/** Inserts `layer` at `index` (default: on top). */
export function insertLayer(doc: Doc, layer: Layer, index: number = doc.layers.length): Doc {
  if (findLayer(doc, layer.id)) throw new Error(`Layer ${layer.id} already exists`);
  const i = Math.max(0, Math.min(index, doc.layers.length));
  return { ...doc, layers: [...doc.layers.slice(0, i), layer, ...doc.layers.slice(i)] };
}

export function removeLayer(doc: Doc, id: LayerId): Doc {
  const i = layerIndex(doc, id);
  if (i < 0) throw new Error(`No layer ${id}`);
  return { ...doc, layers: [...doc.layers.slice(0, i), ...doc.layers.slice(i + 1)] };
}

/** Moves a layer to `index` in the bottom-to-top order. */
export function moveLayer(doc: Doc, id: LayerId, index: number): Doc {
  const from = layerIndex(doc, id);
  if (from < 0) throw new Error(`No layer ${id}`);
  const layers = doc.layers.slice();
  const [layer] = layers.splice(from, 1);
  const to = Math.max(0, Math.min(index, layers.length));
  layers.splice(to, 0, layer!);
  return { ...doc, layers };
}

export type LayerPatch = Partial<Omit<ImageLayer, "id" | "kind" | "imageId" | "width" | "height">>;

/** Returns a doc where the layer is replaced by a patched copy. Other layers keep their identity. */
export function updateLayer(doc: Doc, id: LayerId, patch: LayerPatch): Doc {
  const i = layerIndex(doc, id);
  if (i < 0) throw new Error(`No layer ${id}`);
  const layers = doc.layers.slice();
  layers[i] = { ...doc.layers[i]!, ...patch };
  return { ...doc, layers };
}

export function resizeCanvas(doc: Doc, width: number, height: number): Doc {
  if (!(width > 0 && height > 0)) throw new Error(`Invalid canvas size ${width}x${height}`);
  return { ...doc, width: Math.round(width), height: Math.round(height) };
}

export function clampOpacity(v: number): number {
  return Math.min(1, Math.max(0, v));
}
