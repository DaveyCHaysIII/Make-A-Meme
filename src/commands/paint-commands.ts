/**
 * Commands for brush and eraser strokes.
 *
 * Pixels live outside the document, in PaintImages (src/render/paint-image.ts). A stroke
 * that paints an image in place is undone by writing back the rectangle it touched, so
 * undo keeps only that rectangle, before and after. Writing pixels is a side effect done
 * through `PixelWriter`; history is linear, so whenever a document state is current, every
 * patch after it has been reverted and every patch before it applied.
 */
import type { Rect } from "../model/cutout";
import { findLayer, insertLayer, layerIndex, removeLayer, type Doc, type ImageId, type Layer, type LayerId } from "../model/document";
import type { Command } from "./history";

export type PixelWriter = (imageId: ImageId, rect: Rect, pixels: Uint8Array) => void;

export interface PixelPatch {
  readonly imageId: ImageId;
  readonly rect: Rect;
  readonly before: Uint8Array;
  readonly after: Uint8Array;
}

/**
 * Records pixels that were already changed (by a stroke on screen). The first apply only
 * records; redo writes `after`, undo writes `before`. The document itself doesn't change,
 * so it is copied to tell the renderer to draw again.
 */
export function pixelPatchCommand(patch: PixelPatch, write: PixelWriter, label = "Paint"): Command {
  let applied = true;
  return {
    label,
    apply: (doc) => {
      if (!applied) write(patch.imageId, patch.rect, patch.after);
      applied = true;
      return { ...doc };
    },
    revert: (doc) => {
      write(patch.imageId, patch.rect, patch.before);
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
      return replace(doc, { ...layer, ...images });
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
