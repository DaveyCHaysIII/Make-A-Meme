/**
 * Brush, Eraser and Eyedropper: pointer events in, strokes out.
 *
 * - Brush: drag to paint on the selected layer (or a new Paint layer). Alt-click picks a
 *   colour from the canvas.
 * - Eraser: drag to hide part of the selected layer (or the topmost one under the cursor);
 *   Alt-drag shows it again.
 * - Eyedropper: click to set the brush colour from the canvas.
 *
 * Pointer positions are document pixels. The tool turns them into evenly spaced dabs along
 * a smoothed path (stroke-path.ts); the editor draws them and records the undo step.
 */
import type { Editor } from "../app/editor";
import { dabSpacing, StrokePath, type DabPoint } from "./stroke-path";

type Screen = readonly [number, number];

export class BrushTool {
  private path: StrokePath | null = null;
  private _cursor: Screen | null = null;

  constructor(private readonly editor: Editor) {}

  /** Where the pointer is (canvas CSS px), for the brush outline. */
  get cursor(): Screen | null {
    return this._cursor;
  }

  get stroking(): boolean {
    return this.path !== null;
  }

  /** Returns true when a stroke started, so the caller captures the pointer. */
  pointerDown(doc: DabPoint, screen: Screen, mods: { alt: boolean }): boolean {
    const { editor } = this;
    this._cursor = screen;
    if (editor.tool === "eyedropper" || (editor.tool === "brush" && mods.alt)) {
      editor.pickColor(doc.x, doc.y);
      return false;
    }
    const kind = editor.tool === "eraser" ? (mods.alt ? "restore" : "erase") : "paint";
    if (!editor.beginStroke(kind, doc)) return false;
    const settings = editor.tool === "eraser" ? editor.eraserSettings : editor.brushSettings;
    this.path = new StrokePath(dabSpacing(settings.size));
    editor.strokeDabs(this.path.add(doc));
    return true;
  }

  /** `points` are the pointer positions since the last move (coalesced events), oldest first. */
  pointerMove(points: readonly DabPoint[], screen: Screen | null): void {
    this._cursor = screen;
    if (this.path) {
      const path = this.path;
      this.editor.strokeDabs(points.flatMap((p) => path.add(p)));
    }
    this.editor.toolChanged();
  }

  pointerUp(): void {
    const path = this.path;
    if (!path) return;
    this.path = null;
    this.editor.strokeDabs(path.end());
    this.editor.endStroke();
  }

  /** Escape: drops the stroke in progress. */
  cancel(): void {
    if (!this.path) return;
    this.path = null;
    this.editor.cancelStroke();
  }
}
