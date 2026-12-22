/**
 * Removing a file from the Files panel, as one undo step: the file and every layer placed
 * from it go together, and come back together on undo (issue #30).
 *
 * The Files list lives outside the document, so the command changes it through `FileShelf`
 * as a side effect, like pixel commands write pixels.
 */
import { canvasState, emptyIfNoLayers, insertLayer, removeLayer, withSize, type CanvasState, type ImageId, type Layer } from "../model/document";
import type { Command } from "./history";

export interface ShelfFile {
  readonly id: string;
  readonly name: string;
  readonly imageId: ImageId;
}

export interface FileShelf<F extends ShelfFile> {
  remove(file: F): void;
  insert(file: F, index: number): void;
}

/** True for layers placed from `file`, including painted or cropped ones. */
export function placedFrom(layer: Layer, file: ShelfFile): boolean {
  return layer.fileId === file.id || layer.imageId === file.imageId;
}

export function removeFileCommand<F extends ShelfFile>(file: F, index: number, shelf: FileShelf<F>): Command {
  let removed: { layer: Layer; index: number }[] = [];
  let size: CanvasState = { width: 0, height: 0 };
  return {
    label: "Remove file",
    // The file's pixels must outlive the command while undo can bring the file back.
    introduces: [file.imageId],
    // Once this step can't be undone, nothing can bring the file or its layers back.
    releasesOnDrop: [file.imageId],
    apply: (doc) => {
      removed = doc.layers.flatMap((layer, i) => (placedFrom(layer, file) ? [{ layer, index: i }] : []));
      size = canvasState(doc);
      shelf.remove(file);
      // Removing the layers may leave none: then the canvas empties too.
      return emptyIfNoLayers(removed.reduce((d, r) => removeLayer(d, r.layer.id), doc));
    },
    revert: (doc) => {
      shelf.insert(file, index);
      // Lowest first, so each goes back to its old position.
      return removed.reduce((d, r) => insertLayer(d, r.layer, r.index), withSize(doc, size));
    },
  };
}
