/**
 * Runs brush and eraser strokes for the editor: picks the pixels a stroke paints into,
 * drives the GPU brush, and turns the finished stroke into one undo step.
 *
 * Pixels are copied before they are first painted, so painting a layer never changes the
 * file it came from or another layer that shows the same image:
 * - a layer whose image is a file (or shared with another layer) gets a painted copy,
 * - the eraser gives a layer its own mask edit the first time it erases.
 * After that, strokes change those pixels in place and undo keeps only the touched area.
 */
import { compositeCommand } from "../commands/layer-commands";
import { addPaintLayerCommand, pixelPatchCommand, setLayerImagesCommand } from "../commands/paint-commands";
import type { Command } from "../commands/history";
import type { Rect } from "../model/cutout";
import { findLayer, insertLayer, requireImageLayer, type Doc, type ImageId, type Layer } from "../model/document";
import { apply, centeredTransform, invert, layerToDoc } from "../model/transform";
import type { StrokeStyle } from "../render/brush-reference";
import type { Compositor } from "../render/compositor";
import { PaintImage } from "../render/paint-image";
import type { FileLibrary } from "./files";
import { newId, type ImageStore } from "./images";

export type StrokeKind = "paint" | "erase" | "restore";

export interface BrushSettings {
  /** Diameter in canvas pixels. */
  readonly size: number;
  /** 0..1 */
  readonly hardness: number;
  /** 0..1 (the eraser calls it strength). */
  readonly opacity: number;
}

export const MIN_BRUSH_SIZE = 1;
export const MAX_BRUSH_SIZE = 500;

/** What the painter needs from the editor. */
export interface PaintHost {
  readonly doc: Doc;
  readonly images: ImageStore;
  readonly files: FileLibrary;
  readonly compositor: Compositor;
  preview(doc: Doc): void;
  cancelPreview(): void;
  commit(cmd: Command): void;
  pixelsChanged(): void;
}

interface Stroke {
  layer: Layer;
  imageId: ImageId;
  image: PaintImage;
  /** Changes to the document made for this stroke (a copy, a new mask edit, a new layer). */
  prep: Command | null;
  /** True when the stroke paints pixels made for it, which need no undo patch. */
  fresh: boolean;
  /** True when the stroke adds a new Paint layer. */
  newLayer: boolean;
  toLocal: ReturnType<typeof invert>;
  label: string;
}

const LABELS: Record<StrokeKind, string> = { paint: "Brush stroke", erase: "Erase", restore: "Restore" };

export class Painter {
  private stroke: Stroke | null = null;

  constructor(private readonly host: PaintHost) {}

  get active(): boolean {
    return this.stroke !== null;
  }

  /** True while a stroke is changing this image (a layer's pixels or its mask edit). */
  /** The image a stroke in progress paints on, if any (#73). */
  get strokeImage(): ImageId | undefined {
    return this.stroke?.imageId;
  }

  paintingImage(id: ImageId): boolean {
    return this.stroke?.imageId === id;
  }

  /**
   * Starts a stroke on `layer`, or with the brush and no layer on a new transparent Paint
   * layer the size of the canvas. Returns the layer painted on, or null if nothing can be.
   */
  begin(kind: StrokeKind, layer: Layer | null, settings: BrushSettings, color: readonly [number, number, number]): Layer | null {
    if (this.stroke) this.cancel();
    const { host } = this;
    const doc = host.doc;
    if (doc.width === 0 || doc.height === 0) return null;
    if (!layer && kind !== "paint") return null;

    let prep: Command | null = null;
    let previewDoc: Doc | null = null;
    let imageId: ImageId;
    let fresh = false;
    let target: Layer;

    if (!layer) {
      imageId = host.images.add(PaintImage.transparent(doc.width, doc.height));
      target = {
        kind: "image",
        id: newId("layer"),
        name: "Paint",
        imageId,
        width: doc.width,
        height: doc.height,
        visible: true,
        opacity: 1,
        blendMode: "normal",
        transform: centeredTransform(doc.width, doc.height),
      };
      prep = addPaintLayerCommand(target, LABELS.paint);
      previewDoc = insertLayer(doc, target);
      fresh = true;
    } else if (kind === "paint") {
      if (this.ownsPaintImage(layer, layer.imageId, 4)) {
        imageId = layer.imageId;
      } else {
        // Copied on the GPU; the CPU copy follows tile by tile when needed.
        imageId = this.freshImage(PaintImage.onGpu(layer.width, layer.height, 4), layer.imageId);
        prep = setLayerImagesCommand(layer.id, { imageId }, LABELS.paint);
        fresh = true;
      }
      target = { ...layer, imageId };
    } else {
      const current = layer.maskId;
      if (current && this.ownsPaintImage(layer, current, 1)) {
        imageId = current;
      } else {
        const shared = current ? host.images.get(current) : undefined;
        imageId =
          current && shared instanceof PaintImage
            ? this.freshImage(PaintImage.onGpu(layer.width, layer.height, 1), current)
            : host.images.add(PaintImage.neutralMask(layer.width, layer.height));
        prep = setLayerImagesCommand(layer.id, { maskId: imageId }, LABELS[kind]);
        fresh = true;
      }
      target = { ...requireImageLayer(layer), maskId: imageId };
    }
    if (prep && !previewDoc) previewDoc = replaceLayer(doc, target);

    const image = host.images.get(imageId) as PaintImage;
    let renderTarget;
    try {
      renderTarget = host.compositor.paintTarget(imageId);
    } catch (err) {
      if (fresh) this.release(imageId);
      throw err;
    }
    if (!renderTarget) {
      if (fresh) this.release(imageId);
      return null;
    }
    const m = layerToDoc(target.transform, target.width, target.height);
    const style: StrokeStyle = {
      radius: settings.size / 2,
      hardness: settings.hardness,
      opacity: settings.opacity,
      paint: kind === "paint" ? [color[0], color[1], color[2], 255] : [kind === "erase" ? 0 : 255],
      toDoc: [m[0], m[1], m[3], m[4]],
    };
    host.compositor.brush.begin(renderTarget, image.channels, style);
    this.stroke = { layer: target, imageId, image, prep, fresh, newLayer: !layer, toLocal: invert(m), label: LABELS[kind] };
    if (previewDoc) host.preview(previewDoc);
    return target;
  }

  /** Draws dabs at document points. */
  dabs(points: readonly { x: number; y: number }[]): void {
    const s = this.stroke;
    if (!s || points.length === 0) return;
    const local = points.map((p) => {
      const [x, y] = apply(s.toLocal, p.x, p.y);
      return { x, y };
    });
    if (this.host.compositor.brush.dabs(local)) this.host.pixelsChanged();
  }

  /** Finishes the stroke as one undo step. */
  end(): void {
    const s = this.stroke;
    if (!s) return;
    this.stroke = null;
    const { host } = this;
    const rect: Rect | null = host.compositor.brush.end();
    if (!rect) {
      // Nothing was painted (e.g. the stroke missed the layer): undo the preparations too.
      host.cancelPreview();
      if (s.fresh) this.release(s.imageId);
      return;
    }
    const commands: Command[] = [];
    if (s.prep) commands.push(s.prep);
    if (!s.fresh) {
      // The pixels from before the stroke, for undo: only the rectangle it touched.
      host.compositor.syncTiles(s.imageId, rect, true);
      const before = s.image.readRect(rect);
      commands.push(pixelPatchCommand(s.imageId, rect, before, (id, r, px) => this.swap(id, r, px), s.label));
    }
    // The stroke is on the GPU; the CPU copy catches up later.
    s.image.markStale(rect);
    host.commit(commands.length === 1 ? commands[0]! : compositeCommand(s.label, commands));
  }

  /** Abandons the stroke: the pixels go back as they were. */
  cancel(): void {
    const s = this.stroke;
    if (!s) return;
    this.stroke = null;
    this.host.compositor.brush.cancel();
    this.host.cancelPreview();
    if (s.fresh) this.release(s.imageId);
    this.host.pixelsChanged();
  }

  /** The layer being painted, as it will be once the stroke is committed. */
  get layer(): Layer | null {
    return this.stroke?.layer ?? null;
  }

  /**
   * Undo and redo: writes pixels to the CPU and GPU copies and returns what was there.
   */
  swap(imageId: ImageId, rect: Rect, pixels: Uint8Array): Uint8Array {
    const image = this.host.images.get(imageId);
    if (!(image instanceof PaintImage)) return pixels;
    let gpu = true;
    try {
      this.host.compositor.syncTiles(imageId, rect);
    } catch {
      // No graphics right now: the CPU copy is all there is, and rebuilds the GPU copy.
      image.clearStale();
      gpu = false;
    }
    const old = image.readRect(rect);
    image.writeRect(rect, pixels);
    if (gpu) this.host.compositor.uploadRect(imageId, rect);
    return old;
  }

  /**
   * The graphics context was lost mid-stroke: forget the stroke without touching the GPU.
   * What was painted so far is gone with the context.
   */
  abandon(): void {
    const s = this.stroke;
    if (!s) return;
    this.stroke = null;
    this.host.cancelPreview();
    if (s.fresh) this.host.images.release(s.imageId);
  }

  /**
   * The document changed during a stroke (e.g. an import finished): the preview that shows
   * the stroke's new layer or copy, on top of the new document. Null if the stroke's layer
   * is gone, so the stroke must stop.
   */
  previewFor(doc: Doc): Doc | null {
    const s = this.stroke;
    if (!s) return null;
    const layer = findLayer(doc, s.layer.id);
    if (s.newLayer) return layer ? doc : insertLayer(doc, s.layer);
    if (!layer) return null;
    return s.prep ? replaceLayer(doc, { ...requireImageLayer(layer), imageId: s.layer.imageId, maskId: s.layer.maskId }) : doc;
  }

  /** Adds an image made for a stroke as a copy of `srcId`, on the GPU. */
  private freshImage(image: PaintImage, srcId: ImageId): ImageId {
    const id = this.host.images.add(image);
    try {
      this.host.compositor.copyImage(srcId, id);
    } catch (err) {
      this.release(id);
      throw err;
    }
    return id;
  }

  /**
   * True if `id` is a PaintImage that only this layer uses, so it can be painted in place.
   * History is linear, so only the current document and the Files panel matter.
   */
  private ownsPaintImage(layer: Layer, id: ImageId, channels: 1 | 4): boolean {
    const image = this.host.images.get(id);
    if (!(image instanceof PaintImage) || image.channels !== channels) return false;
    if (this.host.files.usesImage(id)) return false;
    return !this.host.doc.layers.some((l) => l.id !== layer.id && (l.imageId === id || l.maskId === id));
  }

  private release(id: ImageId): void {
    this.host.compositor.releaseImage(id);
    this.host.images.release(id);
  }
}

function replaceLayer(doc: Doc, layer: Layer): Doc {
  if (!findLayer(doc, layer.id)) return doc;
  return { ...doc, layers: doc.layers.map((l) => (l.id === layer.id ? layer : l)) };
}
