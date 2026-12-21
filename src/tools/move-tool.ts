/**
 * Move/Transform tool. Pointer events in, previews and one command per drag out.
 */
import { findLayer, isTextLayer, type LayerId, type TextLayer } from "../model/document";
import { placePoint } from "../model/text";
import { apply, layerToDoc, type Transform } from "../model/transform";
import type { Editor } from "../app/editor";
import { handleDir, rotateFromPointer, scaleFromHandle, translate, type ScaleHandle } from "./transform-math";

export type HandleId = ScaleHandle | "rotate";

type Drag =
  | { kind: "move"; id: LayerId; start: Transform; from: [number, number] }
  | { kind: "scale"; id: LayerId; start: Transform; handle: ScaleHandle }
  | { kind: "rotate"; id: LayerId; start: Transform; from: [number, number] };

const LABELS = { move: "Move layer", scale: "Scale layer", rotate: "Rotate layer" } as const;

export class MoveTool {
  private drag: Drag | null = null;
  private last: Transform | null = null;
  /** A text layer's new box width, while dragging its left or right edge. */
  private lastBox: number | null = null;

  constructor(private readonly editor: Editor) {}

  get dragging(): boolean {
    return this.drag !== null;
  }

  /** `handle` is set when the press started on a transform handle of the selected layer. */
  pointerDown(doc: [number, number], handle: HandleId | null): void {
    const { editor } = this;
    const selected = editor.selectedLayer;

    if (handle && selected) {
      this.drag =
        handle === "rotate"
          ? { kind: "rotate", id: selected.id, start: selected.transform, from: doc }
          : { kind: "scale", id: selected.id, start: selected.transform, handle };
      return;
    }

    const hit = editor.hitTest(doc[0], doc[1]);
    editor.select(hit ?? null);
    const layer = hit ? findLayer(editor.doc, hit) : undefined;
    if (layer) this.drag = { kind: "move", id: layer.id, start: layer.transform, from: doc };
  }

  pointerMove(doc: [number, number], shift: boolean): void {
    const d = this.drag;
    if (!d) return;
    const layer = findLayer(this.editor.doc, d.id);
    if (!layer) return this.cancel();

    let t: Transform;
    if (d.kind === "move") {
      let dx = doc[0] - d.from[0];
      let dy = doc[1] - d.from[1];
      // Shift constrains the move to the dominant axis.
      if (shift) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      t = translate(d.start, dx, dy);
    } else if (d.kind === "scale" && isTextLayer(layer)) {
      const [dx, dy] = handleDir(d.handle);
      if (dy === 0) return this.previewBox(layer, d.handle, doc);
      // Corners resize text keeping its shape; the font size changes on release.
      t = scaleFromHandle(d.start, layer.width, layer.height, d.handle, doc, dx !== 0 || shift);
    } else if (d.kind === "scale") {
      t = scaleFromHandle(d.start, layer.width, layer.height, d.handle, doc, shift);
    } else {
      t = rotateFromPointer(d.start, d.from, doc, shift);
    }
    this.last = t;
    this.editor.previewLayer(d.id, { transform: t });
  }

  pointerUp(): void {
    const d = this.drag;
    const t = this.last;
    const box = this.lastBox;
    this.drag = null;
    this.last = null;
    this.lastBox = null;
    if (!d) return;
    const layer = findLayer(this.editor.doc, d.id);
    if (d.kind === "scale" && isTextLayer(layer)) {
      if (box !== null) return this.editor.text.change(d.id, { boxWidth: box }, this.boxPlacement(layer, d.handle), true, "Resize text box");
      if (t && !sameTransform(t, d.start)) return this.commitTextScale(layer, d.handle, t);
      return this.editor.cancelPreview();
    }
    if (t && !sameTransform(t, d.start)) this.editor.updateLayer(d.id, { transform: t }, LABELS[d.kind]);
    else this.editor.cancelPreview();
  }

  cancel(): void {
    this.drag = null;
    this.last = null;
    this.lastBox = null;
    this.editor.text.cancelPending();
    this.editor.cancelPreview();
  }

  /** Dragging a text layer's left or right edge: the lines re-wrap to the new box width. */
  private previewBox(layer: TextLayer, handle: ScaleHandle, pointer: [number, number]): void {
    const t = scaleFromHandle(layer.transform, layer.width, layer.height, handle, pointer, false);
    const box = Math.max(layer.style.size, Math.round(Math.abs(t.scaleX / layer.transform.scaleX) * layer.width));
    if (box === this.lastBox) return;
    this.lastBox = box;
    this.editor.text.change(layer.id, { boxWidth: box }, this.boxPlacement(layer, handle), false, "Resize text box");
  }

  /** Keeps the edge opposite the dragged one, and the text's anchored top or bottom, in place. */
  private boxPlacement(layer: TextLayer, handle: ScaleHandle) {
    const fx = handleDir(handle)[0] > 0 ? 0 : 1;
    const fy = layer.anchor === "top" ? 0 : 1;
    const at = apply(layerToDoc(layer.transform, layer.width, layer.height), fx * layer.width, fy * layer.height);
    return (w: number, h: number) => placePoint(layer.transform, w, h, fx, fy, at);
  }

  /**
   * A corner of a text layer was dragged: draw the text again at the new size (sharp,
   * unlike stretching its pixels), keeping the opposite corner where it was.
   */
  private commitTextScale(layer: TextLayer, handle: ScaleHandle, t: Transform): void {
    const f = Math.abs(t.scaleX / layer.transform.scaleX);
    const style = { size: layer.style.size * f, outlineWidth: layer.style.outlineWidth * f };
    const boxWidth = layer.boxWidth !== undefined ? Math.max(1, Math.round(layer.boxWidth * f)) : undefined;
    // Text that wraps at a width keeps wrapping at the same place when scaled.
    const maxWidth = layer.maxWidth !== undefined ? Math.max(1, Math.round(layer.maxWidth * f)) : undefined;
    const [dx, dy] = handleDir(handle);
    const fx = (1 - dx) / 2;
    const fy = (1 - dy) / 2;
    // The opposite corner, where it sits in the document.
    const at = apply(layerToDoc(layer.transform, layer.width, layer.height), fx * layer.width, fy * layer.height);
    const unit = { ...t, scaleX: Math.sign(t.scaleX) * Math.abs(layer.transform.scaleX), scaleY: Math.sign(t.scaleY) * Math.abs(layer.transform.scaleY) };
    this.editor.text.change(layer.id, { style, boxWidth, ...(maxWidth !== undefined ? { maxWidth } : {}) }, (w, h) => placePoint(unit, w, h, fx, fy, at), true, "Resize text");
  }
}

function sameTransform(a: Transform, b: Transform): boolean {
  return a.x === b.x && a.y === b.y && a.scaleX === b.scaleX && a.scaleY === b.scaleY && a.rotation === b.rotation;
}
