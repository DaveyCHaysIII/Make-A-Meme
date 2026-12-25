/**
 * A small API on window for Playwright tests: build documents from raw pixels and
 * read back the composited result. Harmless in production; it only exposes what the
 * UI can already do.
 */
import { outputRect } from "../model/crop";
import { addLayerCommand } from "../commands/layer-commands";
import type { Adjustments, Filters } from "../model/adjust";
import type { Cutout } from "../model/cutout";
import { EMPTY_DOC, resizeCanvas, type ImageLayer } from "../model/document";
import type { Editor, ToolId } from "./editor";
import type { BrushSettings } from "./painting";
import { renderTargetCount } from "../render/gl";
import { PaintImage } from "../render/paint-image";
import { newId } from "./images";
import { addBrowserFont, addBrowserFontFile } from "../platform/fonts";
import { answerNextSave } from "../platform/save";
import { setBrowserClipboardStamp } from "../platform/clipboard";
import { encodeImage } from "./export";
import type { ExportFormat } from "./export-encode";

export interface RawImage {
  width: number;
  height: number;
  /** Straight-alpha RGBA, rows top to bottom. */
  data: number[];
}

export type LayerProps = Partial<Pick<ImageLayer, "name" | "opacity" | "blendMode" | "visible" | "transform" | "cutout" | "adjust" | "filters">>;

export interface LayerInfo {
  name: string;
  kind: "image" | "text";
  visible: boolean;
  opacity: number;
  blendMode: string;
  transform: { x: number; y: number; scaleX: number; scaleY: number; rotation: number };
  width: number;
  height: number;
  cutout?: Cutout;
  /** The image is a painted copy (or a Paint layer's own pixels). */
  painted: boolean;
  hasMaskEdit: boolean;
  fileId?: string;
  adjust?: Adjustments;
  filters?: Filters;
}

export interface PaintPixels {
  width: number;
  height: number;
  channels: number;
  /** Premultiplied RGBA, or one byte per pixel for a mask edit. */
  data: number[];
}

export interface StrokeReplay {
  tool: Extract<ToolId, "brush" | "eraser">;
  /** Document points, as the pointer reported them. */
  points: { x: number; y: number }[];
  alt?: boolean;
  settings?: Partial<BrushSettings>;
  color?: string;
}

export interface TestHooks {
  newDocument(width: number, height: number): void;
  addRawLayer(image: RawImage, props?: LayerProps): string;
  /** The crop frame in the document (#102), or null if there is none. */
  crop(): { x: number; y: number; width: number; height: number; enabled: boolean } | null;
  /** What Copy and Save take: the canvas, or the crop frame when it's on (#102). */
  readOutput(): RawImage;
  /** The leak check (#73): images nobody holds, and images on screen that are gone. */
  checkImages(): { unreferenced: string[]; missing: string[] };
  /** How many images have been made so far, and how many exist now. */
  imageCounts(): { created: number; live: number };
  /** How many GPU render targets have been made so far (each one waits for the GPU). */
  renderTargets(): number;
  /**
   * The composited document; with `preview`, the preview document (a drag in progress).
   * Never includes view-only aids such as the Scissors ghost unless `ghost` is passed.
   */
  readPixels(preview?: boolean, ghost?: { layerId: string; alpha: number }, region?: { x: number; y: number; width: number; height: number }): RawImage;
  /** Exactly what the viewport composites: the preview plus view-only aids such as the Scissors ghost. */
  readViewPixels(): RawImage;
  /** The GPU mask for a cut-out on a layer of this size, one byte per pixel. */
  readMask(cutout: Cutout, width: number, height: number): RawImage;
  /** Bottom to top. */
  layerNames(): string[];
  /** Each layer's x position, bottom to top. */
  layerXs(): number[];
  layer(name: string): LayerInfo | undefined;
  selectedName(): string | null;
  view(): { zoom: number; offsetX: number; offsetY: number };
  fileNames(): string[];
  undoDepth(): number;
  undoLabel(): string | undefined;
  render(): void;
  /** Replays a recorded stroke through the tool, as pointer events would. */
  replayStroke(stroke: StrokeReplay): void;
  /** A layer's painted pixels, or its mask edit with `mask`; null if it has none. */
  paintPixels(name: string, mask?: boolean): PaintPixels | null;
  brushColor(): string;
  /** Selects a layer by name, or nothing with null. */
  selectLayer(name: string | null): void;
  /** Draws, then waits until every JPEG-ify the document needs is ready. */
  jpegSettled(): Promise<void>;
  /** The JPEG-ified pixels drawn for a layer (opaque, premultiplied over black), or null. */
  jpegPixels(name: string): RawImage | null;
  /** Whether JPEG-ify ran in its worker. */
  jpegInWorker(): boolean;
  /** Adds a text layer in one step (after its font loads); returns its id. */
  addTextLayer(spec: Parameters<Editor["text"]["addLayer"]>[0]): Promise<string>;
  /** Browser build: makes a font from a font file (base64) available and lists it in the picker. */
  addFont(family: string, base64: string): Promise<void>;
  /**
   * Browser build: lists a font family in the picker without providing it (a missing font).
   * With `refresh` false the picker shows it only once its list is read again.
   */
  listFont(family: string, refresh?: boolean): Promise<void>;
  /**
   * Browser build: lists a font family and provides its file without loading it, as for a
   * font installed while the desktop app is open.
   */
  installFontWhileOpen(family: string, base64: string): Promise<void>;
  /** Whether text is being edited on the canvas. */
  textEditing(): boolean;
  /** How many times the font list has been read. */
  fontReads(): number;
  /** Browser build: the name the next Save "dialog" picks, or null to cancel it. */
  answerNextSave(name: string | null): void;
  /** Browser build: the clipboard's change stamp, as Windows reports it; null for none. */
  setClipboardStamp(stamp: number | null): void;
  /** Adds a layer of random pixels made in the page (big images are too slow to send). */
  addNoiseLayer(width: number, height: number, name: string): string;
  /** Times reading the canvas back and encoding it, as Copy and Save do. */
  timeExport(format: ExportFormat): Promise<{ readMs: number; encodeMs: number; bytes: number }>;
  /**
   * Picks each font in turn, as fast as clicks in the picker, then waits until all of them
   * have loaded.
   */
  pickFonts(families: string[]): Promise<void>;
}

export function installTestHooks(editor: Editor): void {
  const hooks: TestHooks = {
    newDocument(width, height) {
      editor.history.reset(resizeCanvas(EMPTY_DOC, width, height));
    },
    addRawLayer(image, props = {}) {
      const id = newId("layer");
      const layer: ImageLayer = {
        kind: "image",
        id,
        name: props.name ?? id,
        imageId: editor.images.add({ width: image.width, height: image.height, data: Uint8Array.from(image.data) }),
        width: image.width,
        height: image.height,
        visible: props.visible ?? true,
        opacity: props.opacity ?? 1,
        blendMode: props.blendMode ?? "normal",
        ...(props.cutout ? { cutout: props.cutout } : {}),
        ...(props.adjust ? { adjust: props.adjust } : {}),
        ...(props.filters ? { filters: props.filters } : {}),
        transform: props.transform ?? {
          x: editor.doc.width / 2,
          y: editor.doc.height / 2,
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
        },
      };
      editor.history.execute(addLayerCommand(layer));
      return id;
    },
    checkImages() {
      return editor.checkImages();
    },
    imageCounts() {
      return { created: editor.images.created, live: editor.images.size };
    },
    renderTargets() {
      return renderTargetCount();
    },
    crop() {
      const c = editor.doc.crop;
      return c ? { x: c.x, y: c.y, width: c.width, height: c.height, enabled: c.enabled } : null;
    },
    readOutput() {
      const img = editor.compositor.readPixels(editor.doc, { region: outputRect(editor.doc) });
      editor.requestRender();
      return { width: img.width, height: img.height, data: Array.from(img.data) };
    },
    readPixels(preview = false, ghost, region) {
      const img = editor.compositor.readPixels(preview ? editor.displayDoc : editor.doc, { ...(ghost ? { ghost } : {}), ...(region ? { region } : {}) });
      return { width: img.width, height: img.height, data: Array.from(img.data) };
    },
    readViewPixels() {
      const img = editor.compositor.readPixels(editor.displayDoc, editor.viewOptions);
      return { width: img.width, height: img.height, data: Array.from(img.data) };
    },
    readMask(cutout, width, height) {
      const m = editor.compositor.readMask(cutout, width, height);
      return { width: m.width, height: m.height, data: Array.from(m.data) };
    },
    layerNames() {
      return editor.doc.layers.map((l) => l.name);
    },
    layerXs() {
      return editor.doc.layers.map((l) => l.transform.x);
    },
    layer(name) {
      const l = editor.doc.layers.find((x) => x.name === name);
      return (
        l && {
          ...l,
          transform: { ...l.transform },
          kind: l.kind,
          painted: editor.images.get(l.imageId) instanceof PaintImage,
          hasMaskEdit: !!l.maskId,
        }
      );
    },
    selectedName() {
      return editor.selectedLayer?.name ?? null;
    },
    view() {
      return { ...editor.view };
    },
    fileNames() {
      return editor.files.list.map((f) => f.name);
    },
    undoDepth() {
      return editor.history.undoDepth;
    },
    undoLabel() {
      return editor.history.undoLabel;
    },
    replayStroke({ tool, points, alt = false, settings, color }) {
      editor.setTool(tool);
      if (settings && tool === "eraser") editor.setEraserSettings(settings);
      else if (settings) editor.setBrushSettings(settings);
      if (color) editor.setBrushColor(color);
      const [first, ...rest] = points;
      if (!first) return;
      if (!editor.brush.pointerDown(first, [0, 0], { alt })) return;
      for (const p of rest) editor.brush.pointerMove([p], null);
      editor.brush.pointerUp();
    },
    paintPixels(name, mask = false) {
      const l = editor.doc.layers.find((x) => x.name === name);
      const id = l && (mask ? l.maskId : l.imageId);
      const img = id ? editor.images.get(id) : undefined;
      if (!(img instanceof PaintImage)) return null;
      editor.compositor.syncTiles(id!);
      return { width: img.width, height: img.height, channels: img.channels, data: Array.from(img.data) };
    },
    brushColor() {
      return editor.brushColorHex;
    },
    selectLayer(name) {
      editor.select(name === null ? null : (editor.doc.layers.find((l) => l.name === name)?.id ?? null));
    },
    render() {
      editor.render();
    },
    async jpegSettled() {
      // Twice: a JPEG that became ready can start another (a newer amount was asked for).
      for (let i = 0; i < 2; i++) {
        editor.render();
        editor.compositor.readPixels(editor.doc);
        await editor.jpeg.settled();
      }
      editor.render();
    },
    addTextLayer(spec) {
      return editor.text.addLayer(spec);
    },
    async addFont(family, base64) {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const face = new FontFace(family, bytes);
      await face.load();
      document.fonts.add(face);
      addBrowserFont(family);
      await editor.text.fonts.refresh();
    },
    async listFont(family, refresh = true) {
      addBrowserFont(family);
      if (refresh) await editor.text.fonts.refresh();
    },
    fontReads() {
      return editor.text.fonts.reads;
    },
    setClipboardStamp(stamp) {
      setBrowserClipboardStamp(stamp);
    },
    answerNextSave(name) {
      answerNextSave(name);
    },
    addNoiseLayer(width, height, name) {
      const data = new Uint8Array(width * height * 4);
      const words = new Uint32Array(data.buffer);
      let x = 0x9e3779b9;
      for (let i = 0; i < words.length; i++) {
        // xorshift32 with opaque alpha: fast, and as hard to compress as a photo gets.
        x ^= x << 13;
        x ^= x >>> 17;
        x ^= x << 5;
        words[i] = (x | 0xff000000) >>> 0;
      }
      const id = newId("layer");
      editor.history.execute(
        addLayerCommand({
          kind: "image",
          id,
          name,
          imageId: editor.images.add({ width, height, data }),
          width,
          height,
          visible: true,
          opacity: 1,
          blendMode: "normal",
          transform: { x: editor.doc.width / 2, y: editor.doc.height / 2, scaleX: 1, scaleY: 1, rotation: 0 },
        }),
      );
      return id;
    },
    async timeExport(format) {
      const t0 = performance.now();
      const pixels = editor.compositor.readPixels(editor.doc);
      const t1 = performance.now();
      const blob = await encodeImage(pixels, format);
      return { readMs: t1 - t0, encodeMs: performance.now() - t1, bytes: blob.size };
    },
    async pickFonts(families) {
      for (const font of families) editor.text.setStyle({ font }, true);
      await Promise.all(families.map((f) => editor.text.fonts.load(f)));
      // Let the picks waiting on those loads run.
      await new Promise((r) => setTimeout(r, 0));
    },
    async installFontWhileOpen(family, base64) {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      addBrowserFontFile(family, bytes.buffer);
      await editor.text.fonts.refresh();
    },
    textEditing() {
      return editor.text.editing;
    },
    jpegInWorker() {
      return editor.jpeg.usesWorker;
    },
    jpegPixels(name) {
      const l = editor.doc.layers.find((x) => x.name === name);
      const id = l && editor.jpeg.lookup(l);
      const bitmap = id ? editor.jpeg.image(id) : undefined;
      if (!bitmap) return null;
      const c = document.createElement("canvas");
      c.width = bitmap.width;
      c.height = bitmap.height;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(bitmap, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height);
      return { width: d.width, height: d.height, data: Array.from(d.data) };
    },
  };
  (window as unknown as { __makeAMeme: TestHooks }).__makeAMeme = hooks;
}
