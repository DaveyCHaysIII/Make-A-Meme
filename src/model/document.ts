/**
 * The document model: plain, immutable data. No DOM, no WebGL, no platform code.
 *
 * Pixel data is not stored here. An ImageLayer refers to its pixels by `imageId`;
 * the pixels live in an image store owned by the app (see src/app/images.ts).
 */
import type { Adjustments, Filters } from "./adjust";
import type { CropFrame } from "./crop";
import type { Cutout } from "./cutout";
import type { TextStyle } from "./text";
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
  /** Settings from a project file of a newer app version, kept so saving writes them back (ADR 10). */
  readonly unknown?: Readonly<Record<string, unknown>>;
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

/**
 * Text, drawn into pixels like an image so the compositor treats both the same way. The
 * app renders `text` in `style` into an image and stores its id, width and height here;
 * every change to the text or style is a command that brings a newly rendered image.
 */
export interface TextLayer extends LayerBase {
  readonly kind: "text";
  /** As typed; "\n" starts a new line. */
  readonly text: string;
  readonly style: TextStyle;
  /** Lines wrap to fit this width (canvas pixels), and the layer is this wide. */
  readonly boxWidth?: number;
  /**
   * Without a box: lines wrap at this width, but the layer is only as wide as its widest
   * line. Text placed with a click gets the canvas width, so a long paste wraps instead of
   * running off as one line (#74). Without either, only Enter starts a new line.
   */
  readonly maxWidth?: number;
  /** Which edge stays put when the text gets taller or shorter: top text grows down. */
  readonly anchor: "top" | "bottom";
  /** The rendered text. */
  readonly imageId: ImageId;
  readonly width: number;
  readonly height: number;
  readonly adjust?: Adjustments;
  readonly filters?: Filters;
  /** Text layers have no mask: Scissors and the Eraser don't work on them (yet). */
  readonly cutout?: undefined;
  readonly maskId?: undefined;
  readonly fileId?: undefined;
}

export type Layer = ImageLayer | TextLayer;

export function isTextLayer(layer: Layer | undefined): layer is TextLayer {
  return layer?.kind === "text";
}

/** For code that only works on images (masks, cut-outs, painting): throws on a text layer. */
export function requireImageLayer(layer: Layer): ImageLayer {
  if (layer.kind !== "image") throw new Error(`Layer ${layer.id} is a ${layer.kind} layer, not an image`);
  return layer;
}

export interface Doc {
  /** 0 x 0 until the first image is placed. */
  readonly width: number;
  readonly height: number;
  /** Bottom to top. */
  readonly layers: readonly Layer[];
  /** The crop frame (#102), once the Crop tool has made one. Only export, copy and save use it. */
  readonly crop?: CropFrame;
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

/**
 * A document whose last layer has gone goes back to the empty start (0 × 0), so the next
 * image placed becomes the canvas again (owner's decision, #70). Others are unchanged.
 */
export function emptyIfNoLayers(doc: Doc): Doc {
  return doc.layers.length === 0 && !isEmpty(doc) ? { width: 0, height: 0, layers: doc.layers } : doc;
}

/** The canvas size and crop frame of a document, as emptyIfNoLayers() forgets them. */
export interface CanvasState {
  readonly width: number;
  readonly height: number;
  readonly crop?: CropFrame;
}

export function canvasState(doc: Doc): CanvasState {
  return doc.crop ? { width: doc.width, height: doc.height, crop: doc.crop } : { width: doc.width, height: doc.height };
}

/** `doc` with the canvas size and crop frame of `size`: for undoing emptyIfNoLayers. */
export function withSize(doc: Doc, size: CanvasState): Doc {
  if (doc.width === size.width && doc.height === size.height && doc.crop === size.crop) return doc;
  return withCrop({ ...doc, width: size.width, height: size.height }, size.crop);
}

/** `doc` with this crop frame, or none. */
export function withCrop(doc: Doc, crop: CropFrame | undefined): Doc {
  if (doc.crop === crop) return doc;
  if (crop) return { ...doc, crop };
  const { crop: _gone, ...rest } = doc;
  return rest;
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

/** Properties any layer can change through updateLayer. */
export type LayerPatch = Partial<Omit<ImageLayer, "id" | "kind" | "imageId" | "width" | "height">>;

/** What a text edit changes: the text, its style and box, and the newly rendered image. */
export type TextPatch = Partial<Pick<TextLayer, "text" | "style" | "boxWidth" | "maxWidth" | "anchor" | "imageId" | "width" | "height" | "transform" | "name">>;

/** Returns a doc where the layer is replaced by a patched copy. Other layers keep their identity. */
export function updateLayer(doc: Doc, id: LayerId, patch: LayerPatch): Doc {
  const i = layerIndex(doc, id);
  if (i < 0) throw new Error(`No layer ${id}`);
  const layers = doc.layers.slice();
  layers[i] = { ...doc.layers[i]!, ...patch } as Layer;
  return { ...doc, layers };
}

/** Like updateLayer, for a text layer's text, style and rendered image. */
export function updateTextLayer(doc: Doc, id: LayerId, patch: TextPatch): Doc {
  const i = layerIndex(doc, id);
  const layer = doc.layers[i];
  if (!isTextLayer(layer)) throw new Error(`No text layer ${id}`);
  const layers = doc.layers.slice();
  const next: TextLayer = { ...layer, ...patch };
  // Stored without the key when wrapping is off, so equal layers compare equal.
  if (patch.boxWidth === undefined && "boxWidth" in patch) delete (next as { boxWidth?: number }).boxWidth;
  if (patch.maxWidth === undefined && "maxWidth" in patch) delete (next as { maxWidth?: number }).maxWidth;
  layers[i] = next;
  return { ...doc, layers };
}

export function resizeCanvas(doc: Doc, width: number, height: number): Doc {
  if (!(width > 0 && height > 0)) throw new Error(`Invalid canvas size ${width}x${height}`);
  return { ...doc, width: Math.round(width), height: Math.round(height) };
}

export function clampOpacity(v: number): number {
  return Math.min(1, Math.max(0, v));
}
