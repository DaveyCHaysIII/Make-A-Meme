import { describe, expect, it } from "vitest";
import { History } from "../../src/commands/history";
import {
  addLayerCommand,
  compositeCommand,
  duplicateLayerCommand,
  importImageCommand,
  reorderLayerCommand,
  removeLayerCommand,
  updateLayerCommand,
} from "../../src/commands/layer-commands";
import { EMPTY_DOC, insertLayer, type ImageLayer } from "../../src/model/document";
import { IDENTITY_TRANSFORM } from "../../src/model/transform";

function layer(id: string, width = 10, height = 10): ImageLayer {
  return {
    kind: "image",
    id,
    name: id,
    imageId: `img-${id}`,
    width,
    height,
    visible: true,
    opacity: 1,
    blendMode: "normal",
    transform: IDENTITY_TRANSFORM,
  };
}

const { transform: _t, ...bare } = layer("a", 640, 480);

describe("importImageCommand", () => {
  it("sizes an empty canvas to the first image and centres it", () => {
    const h = new History(EMPTY_DOC);
    h.execute(importImageCommand(bare));
    expect([h.doc.width, h.doc.height]).toEqual([640, 480]);
    expect(h.doc.layers[0]?.transform).toMatchObject({ x: 320, y: 240, scaleX: 1, rotation: 0 });
  });

  it("keeps the canvas size for later images and adds them on top", () => {
    const h = new History(EMPTY_DOC);
    h.execute(importImageCommand(bare));
    const { transform: _, ...b } = layer("b", 100, 50);
    h.execute(importImageCommand(b));
    expect([h.doc.width, h.doc.height]).toEqual([640, 480]);
    expect(h.doc.layers.map((l) => l.id)).toEqual(["a", "b"]);
  });

  it("undo restores the empty canvas", () => {
    const h = new History(EMPTY_DOC);
    h.execute(importImageCommand(bare));
    h.undo();
    expect(h.doc).toEqual(EMPTY_DOC);
    h.redo();
    expect(h.doc.width).toBe(640);
  });
});

describe("History", () => {
  it("undoes and redoes in order and clears redo on a new command", () => {
    const h = new History(EMPTY_DOC);
    h.execute(addLayerCommand(layer("a")));
    h.execute(addLayerCommand(layer("b")));
    expect(h.undo()).toBe(true);
    expect(h.doc.layers.map((l) => l.id)).toEqual(["a"]);
    expect(h.canRedo).toBe(true);
    h.execute(addLayerCommand(layer("c")));
    expect(h.canRedo).toBe(false);
    expect(h.redo()).toBe(false);
    expect(h.doc.layers.map((l) => l.id)).toEqual(["a", "c"]);
  });

  it("returns false when there is nothing to undo", () => {
    expect(new History(EMPTY_DOC).undo()).toBe(false);
  });

  it("drops the oldest step past the limit", () => {
    const h = new History(EMPTY_DOC, 2);
    ["a", "b", "c"].forEach((id) => h.execute(addLayerCommand(layer(id))));
    expect(h.undo() && h.undo()).toBe(true);
    expect(h.undo()).toBe(false);
    expect(h.doc.layers.map((l) => l.id)).toEqual(["a"]);
  });

  it("notifies subscribers", () => {
    const h = new History(EMPTY_DOC);
    let calls = 0;
    const off = h.subscribe(() => calls++);
    h.execute(addLayerCommand(layer("a")));
    h.undo();
    off();
    h.redo();
    expect(calls).toBe(2);
  });

  it("exposes labels for the undo/redo UI", () => {
    const h = new History(EMPTY_DOC);
    h.execute(importImageCommand(bare));
    expect(h.undoLabel).toBe("Place image");
    h.undo();
    expect(h.redoLabel).toBe("Place image");
  });
});

describe("layer commands", () => {
  const base = insertLayer(insertLayer(EMPTY_DOC, layer("a")), layer("b"));

  it("remove + undo puts the layer back at its index", () => {
    const h = new History(base);
    h.execute(removeLayerCommand("a"));
    expect(h.doc.layers.map((l) => l.id)).toEqual(["b"]);
    h.undo();
    expect(h.doc.layers.map((l) => l.id)).toEqual(["a", "b"]);
  });

  it("update + undo restores only the changed fields and keeps other layers identical", () => {
    const h = new History(base);
    h.execute(updateLayerCommand("a", { opacity: 0.5, blendMode: "multiply" }));
    expect(h.doc.layers[0]).toMatchObject({ opacity: 0.5, blendMode: "multiply" });
    expect(h.doc.layers[1]).toBe(base.layers[1]);
    h.undo();
    expect(h.doc.layers[0]).toEqual(base.layers[0]);
  });

  it("composite applies in order and reverts in reverse", () => {
    const h = new History(EMPTY_DOC);
    h.execute(compositeCommand("two", [addLayerCommand(layer("a")), updateLayerCommand("a", { visible: false })]));
    expect(h.doc.layers[0]?.visible).toBe(false);
    h.undo();
    expect(h.doc.layers).toHaveLength(0);
  });

  it("deleting the last layer empties the canvas, and undo brings back layer and size (#70)", () => {
    const h = new History(EMPTY_DOC);
    h.execute(importImageCommand(bare));
    const id = h.doc.layers[0]!.id;
    h.execute(removeLayerCommand(id));
    expect([h.doc.width, h.doc.height, h.doc.layers.length]).toEqual([0, 0, 0]);
    // The next image sets the canvas again, centred.
    h.execute(importImageCommand({ ...bare, id: "b", width: 200, height: 100 }, { x: 5, y: 5 }));
    expect([h.doc.width, h.doc.height]).toEqual([200, 100]);
    expect(h.doc.layers[0]?.transform).toMatchObject({ x: 100, y: 50 });
    h.undo();
    h.undo();
    expect([h.doc.width, h.doc.height]).toEqual([640, 480]);
    expect(h.doc.layers.map((l) => l.id)).toEqual([id]);
  });

  it("deleting a layer that isn't the last keeps the canvas size", () => {
    const h = new History(EMPTY_DOC);
    h.execute(importImageCommand(bare));
    h.execute(importImageCommand({ ...bare, id: "b" }));
    h.execute(removeLayerCommand("b"));
    expect([h.doc.width, h.doc.height]).toEqual([640, 480]);
  });

  it("throws on unknown layers", () => {
    expect(() => new History(base).execute(removeLayerCommand("zzz"))).toThrow();
  });
});

describe("image release", () => {
  const imported = (id: string) => {
    const { transform: _x, ...b } = layer(id);
    return importImageCommand(b);
  };

  it("releases images of undone imports once a new action discards them", () => {
    const released: string[] = [];
    const h = new History(EMPTY_DOC, 200, (ids) => released.push(...ids));
    h.execute(imported("a"));
    h.execute(imported("b"));
    h.undo();
    expect(released).toEqual([]); // b can still be redone
    h.execute(imported("c"));
    expect(released).toEqual(["img-b"]);
  });

  it("releases every image from a discarded multi-image import", () => {
    const released: string[] = [];
    const h = new History(EMPTY_DOC, 200, (ids) => released.push(...ids));
    h.execute(compositeCommand("two", [imported("a"), imported("b")]));
    h.undo();
    h.execute(imported("c"));
    expect(released.sort()).toEqual(["img-a", "img-b"]);
  });

  it("keeps images still in the document when the undo limit drops old steps", () => {
    const released: string[] = [];
    const h = new History(EMPTY_DOC, 1, (ids) => released.push(...ids));
    h.execute(imported("a"));
    h.execute(imported("b"));
    expect(released).toEqual([]);
  });

  it("reset releases everything the new document doesn't use", () => {
    const released: string[] = [];
    const h = new History(EMPTY_DOC, 200, (ids) => released.push(...ids));
    h.execute(imported("a"));
    h.execute(imported("b"));
    h.undo();
    h.reset(EMPTY_DOC);
    expect(released.sort()).toEqual(["img-a", "img-b"]);
  });
});

describe("placement, duplicate, reorder", () => {
  const { transform: _p, ...small } = layer("p", 40, 20);

  it("places a later image centred on the given point", () => {
    const h = new History(EMPTY_DOC);
    h.execute(importImageCommand(bare));
    h.execute(importImageCommand(small, { x: 100, y: 50 }));
    expect(h.doc.layers[1]?.transform).toMatchObject({ x: 100, y: 50 });
  });

  it("the first image fills the canvas even when dropped off-centre", () => {
    const h = new History(EMPTY_DOC);
    h.execute(importImageCommand(bare, { x: 5, y: 5 }));
    expect(h.doc.layers[0]?.transform).toMatchObject({ x: 320, y: 240 });
  });

  it("duplicates above the original with an offset, and undoes", () => {
    const base = insertLayer(insertLayer(EMPTY_DOC, layer("a")), layer("b"));
    const h = new History(base);
    h.execute(duplicateLayerCommand("a", "a2"));
    expect(h.doc.layers.map((l) => l.id)).toEqual(["a", "a2", "b"]);
    expect(h.doc.layers[1]).toMatchObject({ name: "a copy", transform: { x: 10, y: 10 } });
    h.undo();
    expect(h.doc.layers.map((l) => l.id)).toEqual(["a", "b"]);
  });

  it("reorders and restores the original position on undo", () => {
    const base = ["a", "b", "c"].reduce((d, id) => insertLayer(d, layer(id)), EMPTY_DOC);
    const h = new History(base);
    h.execute(reorderLayerCommand("a", 2));
    expect(h.doc.layers.map((l) => l.id)).toEqual(["b", "c", "a"]);
    h.undo();
    expect(h.doc.layers.map((l) => l.id)).toEqual(["a", "b", "c"]);
  });
});

describe("coalescing", () => {
  const nudge = (dx: number) => updateLayerCommand("a", { opacity: dx });

  it("merges consecutive commands with the same key into one undo step", () => {
    const h = new History(insertLayer(EMPTY_DOC, layer("a")));
    h.execute(nudge(0.9), "k");
    h.execute(nudge(0.8), "k");
    h.execute(nudge(0.7), "k");
    expect(h.doc.layers[0]?.opacity).toBe(0.7);
    h.undo();
    expect(h.doc.layers[0]?.opacity).toBe(1);
    expect(h.canUndo).toBe(false);
    h.redo();
    expect(h.doc.layers[0]?.opacity).toBe(0.7);
  });

  it("does not merge across a different key, an undo, or breakCoalescing", () => {
    const h = new History(insertLayer(EMPTY_DOC, layer("a")));
    h.execute(nudge(0.9), "k");
    h.execute(nudge(0.8), "other");
    h.execute(nudge(0.7), "k");
    h.breakCoalescing();
    h.execute(nudge(0.6), "k");
    h.undo();
    expect(h.doc.layers[0]?.opacity).toBe(0.7);
    h.undo();
    h.undo();
    expect(h.doc.layers[0]?.opacity).toBe(0.9);
  });
});

describe("History.references", () => {
  it("counts images in the document and in steps reachable by undo or redo", () => {
    const h = new History(EMPTY_DOC);
    expect(h.references("img-a")).toBe(false);
    h.execute(importImageCommand(bare));
    const id = h.doc.layers[0]!.id;
    expect(h.references("img-a")).toBe(true);
    // Deleted, but undo can bring it back.
    h.execute(removeLayerCommand(id));
    expect(h.doc.layers).toHaveLength(0);
    expect(h.references("img-a")).toBe(true);
    // Undone back to the start: redo can still bring it back.
    h.undo();
    h.undo();
    expect(h.references("img-a")).toBe(true);
    // A new step discards redo; nothing can reach the image now.
    h.execute(importImageCommand({ ...bare, id: "b", imageId: "img-b" }));
    expect(h.references("img-a")).toBe(false);
  });
});
