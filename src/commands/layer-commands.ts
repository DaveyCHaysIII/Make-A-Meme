import {
  emptyIfNoLayers,
  findLayer,
  insertLayer,
  layerIndex,
  moveLayer,
  removeLayer,
  resizeCanvas,
  updateLayer,
  withSize,
  type Doc,
  type Layer,
  type LayerId,
  type LayerPatch,
} from "../model/document";
import { centeredTransform } from "../model/transform";
import type { Command } from "./history";

export function addLayerCommand(layer: Layer, index?: number, label = "Add layer"): Command {
  return {
    label,
    apply: (doc) => insertLayer(doc, layer, index),
    revert: (doc) => removeLayer(doc, layer.id),
  };
}

export function removeLayerCommand(id: LayerId, label = "Delete layer"): Command {
  let removed: { layer: Layer; index: number; size: { width: number; height: number } } | undefined;
  return {
    label,
    apply: (doc) => {
      const layer = findLayer(doc, id);
      if (!layer) throw new Error(`No layer ${id}`);
      removed = { layer, index: layerIndex(doc, id), size: { width: doc.width, height: doc.height } };
      // Deleting the last layer empties the canvas.
      return emptyIfNoLayers(removeLayer(doc, id));
    },
    revert: (doc) => {
      if (!removed) throw new Error("removeLayerCommand reverted before it was applied");
      return insertLayer(withSize(doc, removed.size), removed.layer, removed.index);
    },
  };
}

/** Changes layer properties. The previous values are captured when the command is applied. */
export function updateLayerCommand(id: LayerId, patch: LayerPatch, label = "Change layer"): Command {
  let before: LayerPatch | undefined;
  return {
    label,
    apply: (doc) => {
      const layer = findLayer(doc, id);
      if (!layer) throw new Error(`No layer ${id}`);
      before = Object.fromEntries(Object.keys(patch).map((k) => [k, layer[k as keyof LayerPatch]])) as LayerPatch;
      return updateLayer(doc, id, patch);
    },
    revert: (doc) => {
      if (!before) throw new Error("updateLayerCommand reverted before it was applied");
      return updateLayer(doc, id, before);
    },
  };
}

/**
 * Places an image as a new top layer. If the document is still empty, the canvas takes
 * the image's size first. The layer is centred on `at`, or on the canvas.
 */
export function importImageCommand(layer: Omit<Layer, "transform">, at?: { x: number; y: number }): Command {
  let previousSize: { width: number; height: number } | undefined;
  return {
    label: "Place image",
    introduces: [layer.imageId],
    apply: (doc) => {
      previousSize = { width: doc.width, height: doc.height };
      let next: Doc = doc;
      if (doc.layers.length === 0 && (doc.width === 0 || doc.height === 0)) {
        next = resizeCanvas(next, layer.width, layer.height);
      }
      // The first image fills the new canvas exactly, wherever it was dropped.
      const sized = next !== doc;
      const transform =
        at && !sized ? { ...centeredTransform(0, 0), x: at.x, y: at.y } : centeredTransform(next.width, next.height);
      return insertLayer(next, { ...layer, transform } as Layer);
    },
    revert: (doc) => {
      const next = removeLayer(doc, layer.id);
      if (!previousSize) return next;
      return { ...next, width: previousSize.width, height: previousSize.height };
    },
  };
}

/** Copies a layer, puts the copy directly above it and offsets it slightly. */
export function duplicateLayerCommand(id: LayerId, newId: LayerId): Command {
  return {
    label: "Duplicate layer",
    apply: (doc) => {
      const layer = findLayer(doc, id);
      if (!layer) throw new Error(`No layer ${id}`);
      const t = layer.transform;
      const copy: Layer = { ...layer, id: newId, name: `${layer.name} copy`, transform: { ...t, x: t.x + 10, y: t.y + 10 } };
      return insertLayer(doc, copy, layerIndex(doc, id) + 1);
    },
    revert: (doc) => removeLayer(doc, newId),
  };
}

/** Moves a layer to a new position in the stack (index counts from the bottom). */
export function reorderLayerCommand(id: LayerId, toIndex: number): Command {
  let from = -1;
  return {
    label: "Reorder layers",
    apply: (doc) => {
      from = layerIndex(doc, id);
      return moveLayer(doc, id, toIndex);
    },
    revert: (doc) => moveLayer(doc, id, from),
  };
}

/** Runs several commands as one undo step. */
export function compositeCommand(label: string, commands: readonly Command[]): Command {
  return {
    label,
    introduces: commands.flatMap((c) => c.introduces ?? []),
    releasesOnDrop: commands.flatMap((c) => c.releasesOnDrop ?? []),
    cost: commands.reduce((n, c) => n + (c.cost ?? 0), 0),
    apply: (doc) => commands.reduce((d, c) => c.apply(d), doc),
    revert: (doc) => commands.reduceRight((d, c) => c.revert(d), doc),
  };
}
