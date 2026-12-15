import { findLayer, insertLayer, isTextLayer, removeLayer, updateTextLayer, type LayerId, type TextLayer, type TextPatch } from "../model/document";
import type { Command } from "./history";

/** Adds a text layer, bringing its rendered image into the document. */
export function addTextLayerCommand(layer: TextLayer, index?: number, label = "Add text"): Command {
  return {
    label,
    introduces: [layer.imageId],
    apply: (doc) => insertLayer(doc, layer, index),
    revert: (doc) => removeLayer(doc, layer.id),
  };
}

/**
 * Changes a text layer's text, style, box or size. `patch.imageId` is the image rendered
 * for the result; the one it replaces is kept for undo and freed once that is impossible.
 */
export function editTextCommand(id: LayerId, patch: TextPatch, label = "Edit text"): Command {
  let before: TextLayer | undefined;
  return {
    label,
    introduces: patch.imageId ? [patch.imageId] : [],
    get releasesOnDrop() {
      return before && patch.imageId && before.imageId !== patch.imageId ? [before.imageId] : [];
    },
    apply: (doc) => {
      const layer = findLayer(doc, id);
      if (!isTextLayer(layer)) throw new Error(`No text layer ${id}`);
      before = layer;
      return updateTextLayer(doc, id, patch);
    },
    revert: (doc) => {
      if (!before) throw new Error("editTextCommand reverted before it was applied");
      const restore: TextPatch = {};
      for (const key of Object.keys(patch) as (keyof TextPatch)[]) {
        (restore as Record<string, unknown>)[key] = before[key];
      }
      return updateTextLayer(doc, id, restore);
    },
  };
}
