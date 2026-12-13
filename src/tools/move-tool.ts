/**
 * Move/Transform tool. Pointer events in, previews and one command per drag out.
 */
import { findLayer, type LayerId } from "../model/document";
import type { Transform } from "../model/transform";
import type { Editor } from "../app/editor";
import { rotateFromPointer, scaleFromHandle, translate, type ScaleHandle } from "./transform-math";

export type HandleId = ScaleHandle | "rotate";

type Drag =
  | { kind: "move"; id: LayerId; start: Transform; from: [number, number] }
  | { kind: "scale"; id: LayerId; start: Transform; handle: ScaleHandle }
  | { kind: "rotate"; id: LayerId; start: Transform; from: [number, number] };

const LABELS = { move: "Move layer", scale: "Scale layer", rotate: "Rotate layer" } as const;

export class MoveTool {
  private drag: Drag | null = null;
  private last: Transform | null = null;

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
    this.drag = null;
    this.last = null;
    if (!d) return;
    if (t && !sameTransform(t, d.start)) this.editor.updateLayer(d.id, { transform: t }, LABELS[d.kind]);
    else this.editor.cancelPreview();
  }

  cancel(): void {
    this.drag = null;
    this.last = null;
    this.editor.cancelPreview();
  }
}

function sameTransform(a: Transform, b: Transform): boolean {
  return a.x === b.x && a.y === b.y && a.scaleX === b.scaleX && a.scaleY === b.scaleY && a.rotation === b.rotation;
}
