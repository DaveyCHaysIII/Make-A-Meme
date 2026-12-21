import { describe, expect, it } from "vitest";
import { History, referencedImages } from "../../src/commands/history";
import { removeFileCommand, type ShelfFile } from "../../src/commands/file-commands";
import { compositeCommand } from "../../src/commands/layer-commands";
import { addPaintLayerCommand, pixelPatchCommand, setLayerImagesCommand } from "../../src/commands/paint-commands";
import { EMPTY_DOC, insertLayer, type Doc, type ImageLayer } from "../../src/model/document";
import { IDENTITY_TRANSFORM } from "../../src/model/transform";
import { PaintImage } from "../../src/render/paint-image";

function layer(id: string, extra: Partial<ImageLayer> = {}): ImageLayer {
  return {
    kind: "image",
    id,
    name: id,
    imageId: `img-${id}`,
    width: 4,
    height: 4,
    visible: true,
    opacity: 1,
    blendMode: "normal",
    transform: IDENTITY_TRANSFORM,
    ...extra,
  };
}

function docWith(...layers: ImageLayer[]): Doc {
  return layers.reduce((d, l) => insertLayer(d, l), EMPTY_DOC);
}

describe("pixelPatchCommand", () => {
  it("records on first apply, then undo and redo write the rectangle", () => {
    const img = new PaintImage(4, 4, 1);
    const rect = { x: 1, y: 1, width: 2, height: 1 };
    const before = img.readRect(rect);
    const after = Uint8Array.from([9, 9]);
    img.writeRect(rect, after); // the stroke already drew this
    const writes: string[] = [];
    const cmd = pixelPatchCommand("m", rect, before, (id, r, px) => {
      writes.push(`${id}:${[...px]}`);
      const old = img.readRect(r);
      img.writeRect(r, px);
      return old;
    });
    expect(cmd.cost).toBe(2);
    const history = new History(docWith(layer("a")));
    const doc0 = history.doc;
    history.execute(cmd);
    expect(writes).toEqual([]);
    // A new document object, so the renderer draws again.
    expect(history.doc).not.toBe(doc0);
    history.undo();
    expect([...img.readRect(rect)]).toEqual([0, 0]);
    history.redo();
    expect([...img.readRect(rect)]).toEqual([9, 9]);
    expect(writes).toEqual(["m:0,0", "m:9,9"]);
  });
});

describe("setLayerImagesCommand and addPaintLayerCommand", () => {
  it("swap a layer's pixels and introduce the new images", () => {
    const history = new History(docWith(layer("a")));
    history.execute(
      compositeCommand("Erase", [setLayerImagesCommand("a", { imageId: "copy", maskId: "edit" })]),
    );
    expect(history.doc.layers[0]).toMatchObject({ imageId: "copy", maskId: "edit" });
    expect(referencedImages(history.doc)).toEqual(new Set(["copy", "edit"]));
    expect(history.references("edit")).toBe(true);
    history.undo();
    expect(history.doc.layers[0]!.imageId).toBe("img-a");
    expect(history.doc.layers[0]!.maskId).toBeUndefined();
  });

  it("released images include a new paint layer's pixels once undo can't reach them", () => {
    const released: string[] = [];
    const history = new History(EMPTY_DOC, 200, (ids) => released.push(...ids));
    history.execute(addPaintLayerCommand(layer("p", { imageId: "paint" })));
    history.undo();
    history.execute(addPaintLayerCommand(layer("q", { imageId: "other" })));
    expect(released).toEqual(["paint"]);
  });
});

describe("removeFileCommand", () => {
  const file: ShelfFile = { id: "f1", name: "sticker", imageId: "img-s" };

  function shelf(initial: ShelfFile[]) {
    let list = [...initial];
    return {
      get list() {
        return list.map((f) => f.id);
      },
      remove: (f: ShelfFile) => {
        list = list.filter((x) => x.id !== f.id);
      },
      insert: (f: ShelfFile, i: number) => {
        list = [...list.slice(0, i), f, ...list.slice(i)];
      },
    };
  }

  it("removes the file and every layer placed from it, and undo puts all back in place", () => {
    const s = shelf([{ id: "f0", name: "bg", imageId: "img-bg" }, file]);
    const doc = docWith(
      layer("bg", { imageId: "img-bg", fileId: "f0" }),
      layer("s1", { imageId: "img-s", fileId: "f1" }),
      layer("mid", { imageId: "img-x" }),
      // Painted: a different image, but placed from the file.
      layer("s2", { imageId: "painted", fileId: "f1" }),
    );
    const history = new History(doc);
    history.execute(removeFileCommand(file, 1, s));
    expect(s.list).toEqual(["f0"]);
    expect(history.doc.layers.map((l) => l.id)).toEqual(["bg", "mid"]);
    history.undo();
    expect(s.list).toEqual(["f0", "f1"]);
    expect(history.doc.layers.map((l) => l.id)).toEqual(["bg", "s1", "mid", "s2"]);
    history.redo();
    expect(history.doc.layers.map((l) => l.id)).toEqual(["bg", "mid"]);
    // Undo can still bring the file back, so its pixels stay.
    expect(history.references("img-s")).toBe(true);
  });

  it("removes just the file when nothing was placed from it", () => {
    const s = shelf([file]);
    const history = new History(docWith(layer("other")));
    history.execute(removeFileCommand(file, 0, s));
    expect(s.list).toEqual([]);
    expect(history.doc.layers).toHaveLength(1);
  });

  it("removing the file of the only layers empties the canvas; undo restores its size (#70)", () => {
    const s = shelf([file]);
    const doc = { ...docWith(layer("s1", { fileId: "f1" })), width: 350, height: 550 };
    const history = new History(doc);
    history.execute(removeFileCommand(file, 0, s));
    expect([history.doc.width, history.doc.height, history.doc.layers.length]).toEqual([0, 0, 0]);
    history.undo();
    expect([history.doc.width, history.doc.height]).toEqual([350, 550]);
    expect(history.doc.layers.map((l) => l.id)).toEqual(["s1"]);
  });
});

describe("History memory budget", () => {
  const costly = (n: number) => ({ label: "Brush stroke", cost: n, apply: (d: Doc) => ({ ...d }), revert: (d: Doc) => ({ ...d }) });

  it("drops the oldest steps once their pixels pass the budget, keeping the newest", () => {
    const history = new History(EMPTY_DOC, 200, () => {}, 100);
    history.execute(costly(40));
    history.execute(costly(40));
    expect(history.undoDepth).toBe(2);
    history.execute(costly(40));
    expect(history.undoDepth).toBe(2);
    expect(history.cost).toBe(80);
    history.execute(costly(500));
    expect(history.undoDepth).toBe(1);
  });

  it("frees a removed file's pixels when its removal can no longer be undone", () => {
    const released: string[] = [];
    const history = new History(docWith(layer("s", { imageId: "img-s", fileId: "f1" })), 2, (ids) => released.push(...ids));
    history.execute(removeFileCommand({ id: "f1", name: "s", imageId: "img-s" }, 0, { remove: () => {}, insert: () => {} }));
    history.execute(costly(1));
    expect(released).toEqual([]);
    history.execute(costly(1));
    expect(released).toEqual(["img-s"]);
  });
});
