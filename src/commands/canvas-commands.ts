import { referencedImages, type Command } from "./history";
import type { Doc, ImageLayer } from "../model/document";
import { centeredTransform } from "../model/transform";

/**
 * Replaces the whole document with a blank canvas of the layer's size, holding just that
 * layer (#85). One undo step: undoing it brings back everything that was there.
 */
export function newCanvasCommand(layer: Omit<ImageLayer, "transform">): Command {
  let before: Doc | undefined;
  return {
    label: "New canvas",
    introduces: [layer.imageId],
    // Once this can't be undone, nothing can bring back the old layers' pixels.
    get releasesOnDrop() {
      return before ? [...referencedImages(before)] : [];
    },
    apply: (doc) => {
      before = doc;
      const full: ImageLayer = { ...layer, transform: centeredTransform(layer.width, layer.height) };
      return { width: layer.width, height: layer.height, layers: [full] };
    },
    revert: () => {
      if (!before) throw new Error("newCanvasCommand reverted before it was applied");
      return before;
    },
  };
}
