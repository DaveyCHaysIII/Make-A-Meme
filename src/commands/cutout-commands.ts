import { translateCutout, type Rect } from "../model/cutout";
import { findLayer, layerIndex, type Doc, type ImageId, type Layer, type LayerId } from "../model/document";
import { apply, layerToDoc } from "../model/transform";
import type { Command } from "./history";

/**
 * Trims a layer to `rect` (layer pixels), using `imageId` for the cropped pixels. Nothing
 * moves on the canvas: the layer's centre shifts to the middle of the kept part, and the
 * cut-out's points shift with it.
 */
export function cropLayerCommand(id: LayerId, imageId: ImageId, rect: Rect, maskId?: ImageId, label = "Crop to cut-out"): Command {
  let before: Layer | undefined;
  return {
    label,
    introduces: maskId ? [imageId, maskId] : [imageId],
    apply: (doc) => {
      const layer = findLayer(doc, id);
      if (!layer) throw new Error(`No layer ${id}`);
      before = layer;
      const cropped = croppedLayer(layer, imageId, rect);
      return replaceLayer(doc, maskId ? { ...cropped, maskId } : cropped);
    },
    revert: (doc) => {
      if (!before) throw new Error("cropLayerCommand reverted before it was applied");
      return replaceLayer(doc, before);
    },
  };
}

export function croppedLayer(layer: Layer, imageId: ImageId, rect: Rect): Layer {
  const m = layerToDoc(layer.transform, layer.width, layer.height);
  const [x, y] = apply(m, rect.x + rect.width / 2, rect.y + rect.height / 2);
  const cropped: Layer = {
    ...layer,
    imageId,
    width: rect.width,
    height: rect.height,
    transform: { ...layer.transform, x, y },
  };
  return layer.cutout ? { ...cropped, cutout: translateCutout(layer.cutout, -rect.x, -rect.y) } : cropped;
}

function replaceLayer(doc: Doc, layer: Layer): Doc {
  const i = layerIndex(doc, layer.id);
  const layers = doc.layers.slice();
  layers[i] = layer;
  return { ...doc, layers };
}
