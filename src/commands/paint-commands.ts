/**
 * Commands for brush and eraser strokes.
 *
 * Pixels live outside the document, in PaintImages (src/render/paint-image.ts). A stroke
 * that paints an image in place is undone by swapping back the rectangle it touched, so
 * undo keeps only that rectangle. Writing pixels is a side effect done through `PixelSwap`;
 * history is linear, so whenever a document state is current, every patch after it has been
 * reverted and every patch before it applied.
 */
import type { Rect } from "../model/cutout";
import { findLayer, insertLayer, layerIndex, removeLayer, requireImageLayer, type Doc, type ImageId, type Layer, type LayerId } from "../model/document";
import type { Command } from "./history";

/** Writes `pixels` into `rect` of an image and returns the pixels that were there. */
export type PixelSwap = (imageId: ImageId, rect: Rect, pixels: Uint8Array) => Uint8Array;

/**
 * Records a stroke that already changed pixels on screen, given the pixels from before it.
 * The first apply only records. After that, undo and redo each swap the stored rectangle
 * with what the image holds, so only one copy of the rectangle is kept at a time. The
 * document itself doesn't change, so it is copied to tell the renderer to draw again.
 */
export function pixelPatchCommand(
  imageId: ImageId,
  rect: Rect,
  before: Uint8Array,
  swap: PixelSwap,
  label = "Paint",
): Command {
  let saved = before;
  let applied = true;
  return {
    label,
    cost: before.byteLength,
    apply: (doc) => {
      if (!applied) saved = swap(imageId, rect, saved);
      applied = true;
      return { ...doc };
    },
    revert: (doc) => {
      if (applied) saved = swap(imageId, rect, saved);
      applied = false;
      return { ...doc };
    },
  };
}

/** Points a layer at different pixels: a painted copy of its image, or a new mask edit. */
export function setLayerImagesCommand(
  id: LayerId,
  images: { imageId?: ImageId; maskId?: ImageId },
  label = "Paint",
): Command {
  let before: Layer | undefined;
  return {
    label,
    introduces: [images.imageId, images.maskId].filter((x): x is ImageId => !!x),
    apply: (doc) => {
      const layer = findLayer(doc, id);
      if (!layer) throw new Error(`No layer ${id}`);
      before = layer;
      return replace(doc, { ...requireImageLayer(layer), ...images });
    },
    revert: (doc) => {
      if (!before) throw new Error("setLayerImagesCommand reverted before it was applied");
      return replace(doc, before);
    },
  };
}

/** Adds a layer whose pixels were made for it (e.g. a new Paint layer). */
export function addPaintLayerCommand(layer: Layer, label = "Paint"): Command {
  return {
    label,
    introduces: [layer.imageId, ...(layer.maskId ? [layer.maskId] : [])],
    apply: (doc) => insertLayer(doc, layer),
    revert: (doc) => removeLayer(doc, layer.id),
  };
}

function replace(doc: Doc, layer: Layer): Doc {
  const layers = doc.layers.slice();
  layers[layerIndex(doc, layer.id)] = layer;
  return { ...doc, layers };
}
