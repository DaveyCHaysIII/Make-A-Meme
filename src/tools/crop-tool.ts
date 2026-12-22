/**
 * Crop tool (#102): drag the frame's handles to resize it, or inside it to move it. A
 * preview while dragging, one command on release. Nothing but the frame changes.
 */
import type { Rect } from "../model/cutout";
import { dragCropHandle, moveCropRect, sameRect, type CropFrame, type CropHandle } from "../model/crop";
import type { Editor } from "../app/editor";

type Drag =
  | { kind: "resize"; start: CropFrame; handle: CropHandle }
  | { kind: "move"; start: CropFrame; from: readonly [number, number] };

export class CropTool {
  private drag: Drag | null = null;
  private last: Rect | null = null;

  constructor(private readonly editor: Editor) {}

  get dragging(): boolean {
    return this.drag !== null;
  }

  /** `handle` is set when the press started on one of the frame's handles. */
  pointerDown(doc: readonly [number, number], handle: CropHandle | null): void {
    const start = this.editor.cropFrame;
    if (handle) {
      this.drag = { kind: "resize", start, handle };
      return;
    }
    const inside = doc[0] >= start.x && doc[1] >= start.y && doc[0] <= start.x + start.width && doc[1] <= start.y + start.height;
    if (inside) this.drag = { kind: "move", start, from: doc };
  }

  pointerMove(doc: readonly [number, number], shift: boolean): void {
    const d = this.drag;
    if (!d) return;
    let rect: Rect;
    if (d.kind === "resize") {
      rect = dragCropHandle(d.start, d.handle, doc, shift, this.editor.maxTextureSide);
    } else {
      let dx = doc[0] - d.from[0];
      let dy = doc[1] - d.from[1];
      // Shift keeps the move to one axis, as in the Move tool.
      if (shift) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      rect = moveCropRect(d.start, dx, dy);
    }
    if (this.last && sameRect(rect, this.last)) return;
    this.last = rect;
    this.editor.previewCrop({ ...rect, enabled: this.enabledAfter(d) });
  }

  pointerUp(): void {
    const d = this.drag;
    const rect = this.last;
    this.drag = null;
    this.last = null;
    if (!d) return;
    if (rect && !sameRect(rect, d.start)) {
      this.editor.setCrop({ ...rect, enabled: this.enabledAfter(d) }, d.kind === "move" ? "Move crop frame" : "Resize crop frame");
    } else {
      this.editor.cancelPreview();
    }
  }

  cancel(): void {
    this.drag = null;
    this.last = null;
    this.editor.cancelPreview();
  }

  /** The first drag makes the frame and turns it on; after that, on or off stays as it is. */
  private enabledAfter(d: Drag): boolean {
    return this.editor.doc.crop ? d.start.enabled : true;
  }
}
