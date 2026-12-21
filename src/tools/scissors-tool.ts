/**
 * Scissors tool: place points around the part of a layer to keep; when the shape closes,
 * the outside is hidden (a cut-out mask, see src/model/cutout.ts).
 *
 * - Click to add a point; hold and drag to draw freehand. Both can be mixed.
 * - Click the first point, double-click or press Enter to close. Backspace removes the
 *   last point, Escape cancels.
 * - A new shape replaces the cut-out; with Shift it adds a region, with Alt it cuts a hole.
 * - With no shape in progress, drag a point of the cut-out to move it, or press on an
 *   edge to add a point there.
 *
 * Pointer positions are canvas pixels (CSS px from the canvas's top-left). Points are
 * stored in the layer's own pixels so the cut-out follows the layer.
 */
import type { Editor } from "../app/editor";
import {
  addRegion,
  insertPoint,
  movePoint,
  segmentDistance,
  simplify,
  type Cutout,
  type CutMode,
  type Point,
} from "../model/cutout";
import { findLayer, type Layer, type LayerId } from "../model/document";
import { apply, invert, layerToDoc } from "../model/transform";
import { docToScreen, screenToDoc } from "../render/view";

/** Screen distances, in CSS px. */
export const CLOSE_RADIUS = 9;
export const VERTEX_RADIUS = 7;
export const EDGE_RADIUS = 5;
/** A press that moves further than this becomes a freehand stroke. */
const DRAG_THRESHOLD = 4;
/** Freehand points are recorded at least this far apart, then simplified to this tolerance. */
const FREEHAND_SPACING = 2;
const FREEHAND_TOLERANCE = 0.75;
const DOUBLE_CLICK_MS = 400;
const DOUBLE_CLICK_RADIUS = 5;

export type DraftMode = "replace" | CutMode;
type Screen = readonly [number, number];

export interface Draft {
  readonly layerId: LayerId;
  readonly mode: DraftMode;
  /** Layer pixels. */
  readonly points: readonly Point[];
}

type Press =
  | { kind: "draft"; down: Screen; firstIndex: number; freehand: boolean; lastScreen: Screen }
  | {
      kind: "vertex";
      layerId: LayerId;
      region: number;
      index: number;
      /** The cut-out before the press (for undo), and the one the drag edits (with a new point, if any). */
      start: Cutout;
      base: Cutout;
      current: Cutout;
    };

const LABELS: Record<DraftMode, string> = { replace: "Cut out", add: "Add to cut-out", subtract: "Cut hole" };

export class ScissorsTool {
  private _draft: Draft | null = null;
  private press: Press | null = null;
  private _cursor: Screen | null = null;
  private lastClick: { time: number; at: Screen } | null = null;

  constructor(private readonly editor: Editor) {}

  get draft(): Draft | null {
    return this._draft;
  }

  /** Where the pointer is, for the rubber-band line. */
  get cursor(): Screen | null {
    return this._cursor;
  }

  /** True while a point of the cut-out is being dragged (undo waits until it ends). */
  get draggingPoint(): boolean {
    return this.press?.kind === "vertex";
  }

  /** True when a click now would close the shape (the first point is highlighted). */
  get nearFirst(): boolean {
    const d = this._draft;
    const c = this._cursor;
    const layer = this.layer();
    if (!d || !c || !layer || d.points.length < 3 || this.press?.kind === "draft") return false;
    return dist(this.toScreen(layer, d.points[0]!), c) <= CLOSE_RADIUS;
  }

  pointerDown(at: Screen, mods: { shift: boolean; alt: boolean }, time = performance.now()): void {
    const { editor } = this;
    // Touch has no hover, so the last known position may be stale: the press is where we are.
    this._cursor = at;
    let layer = this.layer();
    if (this._draft && this._draft.layerId !== layer?.id) this.cancel();

    if (!layer) {
      const hit = editor.hitTest(...screenToDoc(editor.view, at[0], at[1]));
      if (!hit) {
        editor.setMessage("Click a layer to cut it out");
        return;
      }
      editor.select(hit);
      layer = this.layer()!;
    }
    if (layer.kind === "text") {
      editor.setMessage("Scissors don't work on text layers yet");
      return;
    }

    const click = this.lastClick;
    this.lastClick = { time, at };
    const draft = this._draft;
    if (draft) {
      const doubleClick = click && time - click.time <= DOUBLE_CLICK_MS && dist(click.at, at) <= DOUBLE_CLICK_RADIUS;
      if ((doubleClick || this.nearFirst) && draft.points.length >= 3) {
        this.lastClick = null;
        this.close();
        return;
      }
      // A second click on the same spot adds nothing.
      const last = draft.points.at(-1)!;
      if (dist(this.toScreen(layer, last), at) > 1) this.setDraft({ ...draft, points: [...draft.points, this.toLayer(layer, at)] });
    } else {
      if (!mods.shift && !mods.alt && layer.cutout && this.startVertexDrag(layer, layer.cutout, at)) return;
      const mode: DraftMode = mods.shift ? "add" : mods.alt ? "subtract" : "replace";
      this.setDraft({ layerId: layer.id, mode, points: [this.toLayer(layer, at)] });
    }
    this.press = { kind: "draft", down: at, firstIndex: this._draft!.points.length - 1, freehand: false, lastScreen: at };
  }

  pointerMove(at: Screen | null): void {
    this._cursor = at;
    const press = this.press;
    const layer = this.layer();
    if (!press || !at || !layer) {
      // Hovering only changes the screen while a shape is in progress (the rubber band).
      if (this._draft) this.editor.toolChanged();
      return;
    }

    if (press.kind === "vertex") {
      const cutout = movePoint(press.base, press.region, press.index, this.toLayer(layer, at));
      press.current = cutout;
      this.editor.previewLayer(press.layerId, { cutout });
      return;
    }
    const d = this._draft!;
    if (!press.freehand && dist(at, press.down) > DRAG_THRESHOLD) {
      press.freehand = true;
      this.lastClick = null; // a stroke is not half of a double-click
    }
    if (press.freehand && dist(at, press.lastScreen) >= FREEHAND_SPACING) {
      press.lastScreen = at;
      this.setDraft({ ...d, points: [...d.points, this.toLayer(layer, at)] });
      return;
    }
    this.editor.toolChanged();
  }

  pointerUp(): void {
    const press = this.press;
    this.press = null;
    if (!press) return;
    if (press.kind === "vertex") {
      if (press.current !== press.start) this.editor.updateLayer(press.layerId, { cutout: press.current }, "Edit cut-out");
      else this.editor.cancelPreview();
      return;
    }
    const d = this._draft;
    const layer = this.layer();
    if (!press.freehand || !d || !layer) return this.editor.toolChanged();
    // Thin out the freehand stroke: keep the points needed to stay within a fraction of
    // a screen pixel of what was drawn.
    const before = d.points.slice(0, press.firstIndex);
    const stroke = simplify(d.points.slice(press.firstIndex), FREEHAND_TOLERANCE / this.screenPxPerLayerPx(layer));
    const points = [...before, ...stroke];
    this.setDraft({ ...d, points });
    // A lasso that ends where it started closes itself.
    const end = this.toScreen(layer, points.at(-1)!);
    if (points.length >= 4 && dist(end, this.toScreen(layer, points[0]!)) <= CLOSE_RADIUS) {
      this.setDraft({ ...d, points: points.slice(0, -1) });
      this.close();
    }
  }

  /** The pointer was lost mid-press (e.g. alt-tab): keep a freehand stroke, drop a point drag. */
  lostPointer(): void {
    if (this.press?.kind === "vertex") this.cancel();
    else this.pointerUp();
  }

  /** Keys while the tool is active. Returns true if the key was used. */
  key(key: string): boolean {
    if (this.press?.kind === "vertex") {
      if (key !== "Escape") return false;
      this.cancel();
      return true;
    }
    const d = this._draft;
    if (!d) return false;
    if (key === "Escape") {
      this.cancel();
    } else if (key === "Enter") {
      if (d.points.length >= 3) this.close();
    } else if (key === "Backspace" || key === "Delete") {
      if (this.press) return true;
      if (d.points.length <= 1) this.cancel();
      else this.setDraft({ ...d, points: d.points.slice(0, -1) });
    } else {
      return false;
    }
    return true;
  }

  /** Drops the shape in progress and any point drag. */
  cancel(): void {
    const hadVertex = this.press?.kind === "vertex";
    this.press = null;
    this.lastClick = null;
    this._draft = null;
    if (hadVertex) this.editor.cancelPreview();
    this.editor.toolChanged();
  }

  /** Turns the shape in progress into the layer's cut-out. */
  close(): void {
    const d = this._draft;
    this.press = null;
    this._draft = null;
    const layer = d && findLayer(this.editor.doc, d.layerId);
    if (!d || !layer || d.points.length < 3) return this.editor.toolChanged();
    let cutout: Cutout;
    if (d.mode === "replace") {
      cutout = { feather: layer.cutout?.feather ?? 0, invert: layer.cutout?.invert ?? false, regions: [{ mode: "add", points: d.points }] };
    } else {
      cutout = addRegion(layer.cutout, { mode: d.mode, points: d.points }, layer);
    }
    this.editor.updateLayer(layer.id, { cutout }, LABELS[d.mode]);
  }

  /** Starts dragging a point under the pointer, or a new point on an edge. */
  private startVertexDrag(layer: Layer, cutout: Cutout, at: Screen): boolean {
    let best: { region: number; index: number; d: number } | null = null;
    cutout.regions.forEach((r, ri) =>
      r.points.forEach((q, i) => {
        const d = dist(this.toScreen(layer, q), at);
        if (d <= VERTEX_RADIUS && (!best || d < best.d)) best = { region: ri, index: i, d };
      }),
    );
    const found = best as { region: number; index: number } | null;
    if (found) {
      this.press = { kind: "vertex", layerId: layer.id, region: found.region, index: found.index, start: cutout, base: cutout, current: cutout };
      return true;
    }
    let edge: { region: number; index: number; d2: number } | null = null;
    cutout.regions.forEach((r, ri) =>
      r.points.forEach((q, i) => {
        const a = this.toScreen(layer, q);
        const b = this.toScreen(layer, r.points[(i + 1) % r.points.length]!);
        const { d2 } = segmentDistance({ x: a[0], y: a[1] }, { x: b[0], y: b[1] }, at[0], at[1]);
        if (d2 <= EDGE_RADIUS * EDGE_RADIUS && (!edge || d2 < edge.d2)) edge = { region: ri, index: i + 1, d2 };
      }),
    );
    const e = edge as { region: number; index: number } | null;
    if (!e) return false;
    const inserted = insertPoint(cutout, e.region, e.index, this.toLayer(layer, at));
    this.press = { kind: "vertex", layerId: layer.id, region: e.region, index: e.index, start: cutout, base: inserted, current: inserted };
    this.editor.previewLayer(layer.id, { cutout: inserted });
    return true;
  }

  private setDraft(d: Draft): void {
    this._draft = d;
    this.editor.toolChanged();
  }

  private layer(): Layer | undefined {
    return this.editor.selectedLayer;
  }

  toLayer(layer: Layer, at: Screen): Point {
    const [dx, dy] = screenToDoc(this.editor.view, at[0], at[1]);
    const [x, y] = apply(invert(layerToDoc(layer.transform, layer.width, layer.height)), dx, dy);
    return { x, y };
  }

  toScreen(layer: Layer, q: Point): [number, number] {
    return docToScreen(this.editor.view, ...apply(layerToDoc(layer.transform, layer.width, layer.height), q.x, q.y));
  }

  private screenPxPerLayerPx(layer: Layer): number {
    const a = this.toScreen(layer, { x: 0, y: 0 });
    const b = this.toScreen(layer, { x: 1, y: 0 });
    return Math.max(1e-6, dist(a, b));
  }
}

function dist(a: Screen, b: Screen): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}
