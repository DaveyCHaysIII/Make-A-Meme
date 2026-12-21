import { describe, expect, it } from "vitest";
import { History, referencedImages, type Command } from "../../src/commands/history";
import { cropLayerCommand } from "../../src/commands/cutout-commands";
import { addLayerCommand, duplicateLayerCommand, importImageCommand, removeLayerCommand, updateLayerCommand } from "../../src/commands/layer-commands";
import { setLayerImagesCommand } from "../../src/commands/paint-commands";
import { EMPTY_DOC, type ImageLayer } from "../../src/model/document";
import { IDENTITY_TRANSFORM } from "../../src/model/transform";

function layer(id: string, imageId = `img-${id}`): ImageLayer {
  return { kind: "image", id, name: id, imageId, width: 10, height: 10, visible: true, opacity: 1, blendMode: "normal", transform: IDENTITY_TRANSFORM };
}

/** A history whose released images are recorded, with a step limit of `limit`. */
function tracked(limit: number) {
  const released: string[] = [];
  const h = new History(EMPTY_DOC, limit, (ids) => released.push(...ids));
  return { h, released };
}

describe("history holds images for undo and frees them when it can't (#73)", () => {
  it("a painted copy's original is freed once the paint step falls off the history", () => {
    const { h, released } = tracked(1);
    h.execute(addLayerCommand(layer("a")));
    h.execute(setLayerImagesCommand("a", { imageId: "img-a-painted" }));
    expect(released).toEqual([]); // undo can still bring img-a back
    h.execute(updateLayerCommand("a", { opacity: 0.5 }));
    expect(released).toEqual(["img-a"]);
  });

  it("a cropped layer's original is freed once the crop falls off the history", () => {
    const { h, released } = tracked(1);
    h.execute(addLayerCommand(layer("a")));
    h.execute(cropLayerCommand("a", "img-a-cropped", { x: 0, y: 0, width: 5, height: 5 }));
    h.execute(updateLayerCommand("a", { opacity: 0.5 }));
    expect(released).toEqual(["img-a"]);
  });

  it("a deleted layer's image is freed once the delete falls off the history", () => {
    const { h, released } = tracked(1);
    h.execute(addLayerCommand(layer("a")));
    h.execute(addLayerCommand(layer("b")));
    h.execute(removeLayerCommand("a"));
    expect(released).toEqual([]);
    h.execute(updateLayerCommand("b", { opacity: 0.5 }));
    expect(released).toEqual(["img-a"]);
  });

  it("an image another layer still shows is never freed", () => {
    const { h, released } = tracked(1);
    h.execute(addLayerCommand(layer("a")));
    h.execute(duplicateLayerCommand("a", "a2"));
    h.execute(removeLayerCommand("a"));
    h.execute(updateLayerCommand("a2", { opacity: 0.5 }));
    expect(released).toEqual([]);
    expect(h.reachableImages().has("img-a")).toBe(true);
  });

  it("over a long random sequence, nothing leaks and nothing in use is freed", () => {
    // A small seeded random sequence of steps, undos and redos, with a short history.
    let seed = 7;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    const { h, released } = tracked(5);
    const made = new Set<string>();
    let next = 0;
    const freshImage = () => {
      const id = `img${next++}`;
      made.add(id);
      return id;
    };
    for (let step = 0; step < 400; step++) {
      const layers = h.doc.layers;
      const pick = layers.length ? layers[rand(layers.length)]!.id : undefined;
      const op = rand(8);
      let cmd: Command | undefined;
      if (op === 0 || !pick) cmd = importImageCommand({ ...layer(`l${next}`, freshImage()) });
      else if (op === 1) cmd = removeLayerCommand(pick);
      else if (op === 2) cmd = setLayerImagesCommand(pick, { imageId: freshImage() });
      else if (op === 3) cmd = cropLayerCommand(pick, freshImage(), { x: 0, y: 0, width: 5, height: 5 });
      else if (op === 4) cmd = duplicateLayerCommand(pick, `d${next++}`);
      else if (op === 5) cmd = updateLayerCommand(pick, { opacity: rand(100) / 100 });
      if (cmd) h.execute(cmd);
      else if (op === 6) h.undo();
      else h.redo();

      const freed = new Set(released);
      const alive = [...made].filter((id) => !freed.has(id));
      const reachable = h.reachableImages();
      // Nothing leaked: every image not yet freed is still needed by some state.
      expect(alive.filter((id) => !reachable.has(id))).toEqual([]);
      // Nothing in use was freed.
      expect([...referencedImages(h.doc)].filter((id) => freed.has(id))).toEqual([]);
      // Each image is freed at most once.
      expect(released.length).toBe(freed.size);
    }
  });
});
