/**
 * The editor's state and actions: document history, files, selection, active tool,
 * view (zoom/pan) and rendering. The UI (src/ui) reads this and calls its methods;
 * input handlers (canvas-input.ts, shortcuts.ts) translate events into these calls.
 */
import { History, referencedImages, type Command } from "../commands/history";
import { newCanvasCommand, setCropCommand } from "../commands/canvas-commands";
import { canvasRect, clampCropSide, cropFrameOf, isCropped, outputRect, sameFrame, sameRect, viewRegion, type CropFrame } from "../model/crop";
import { blankPixels, canvasLayerName, clampCanvasSide, DEFAULT_NEW_CANVAS, type NewCanvasSpec } from "../model/new-canvas";
import {
  addLayerCommand,
  duplicateLayerCommand,
  importImageCommand,
  removeLayerCommand,
  reorderLayerCommand,
  updateLayerCommand,
  compositeCommand,
} from "../commands/layer-commands";
import {
  EMPTY_DOC,
  findLayer,
  isEmpty,
  isTextLayer,
  layerIndex,
  updateLayer,
  type Doc,
  type ImageId,
  type Layer,
  type LayerId,
  type LayerPatch,
} from "../model/document";
import { forgetProjectPath, pathOf, pickOpenFiles, saveProjectFile, useProjectPath } from "../platform/project";
import { setWindowTitle } from "../platform/window";
import { APP_VERSION, appTitle } from "./app-info";
import { isProjectName, PROJECT_EXTENSION } from "./project-file";
import { buildProject, readProject, withImageIds } from "./project-io";
import { ProjectError } from "../model/project";
import { clipboardStamp, readClipboard, writeClipboardImage, type ClipboardStamp } from "../platform/clipboard";
import { matchesSignature, signatureOf, type PictureSignature } from "./layer-clipboard";
import { layerBounds } from "../model/transform";
import { pickSavePath, writeSavedFile } from "../platform/save";
import { formatOfName } from "./export-encode";
import { encodeImage } from "./export";
import type { RgbaImage } from "../render/pixels";
import { FrameStats, type FrameSummary } from "./frame-stats";
import { GpuTimer } from "../render/gpu-timer";
import { Compositor, type CompositeOptions } from "../render/compositor";
import { centered, clampZoom, fitView, screenToDoc, zoomAt, type ViewState } from "../render/view";
import { ScreenRenderer } from "../render/viewport";
import { ScissorsTool } from "../tools/scissors-tool";
import { BrushTool } from "../tools/brush-tool";
import { hitTestLayers } from "../tools/transform-math";
import { MAX_BRUSH_SIZE, MIN_BRUSH_SIZE, Painter, type BrushSettings, type StrokeKind } from "./painting";
import { flip, translate } from "../tools/transform-math";
import { cropLayerCommand } from "../commands/cutout-commands";
import { removeFileCommand } from "../commands/file-commands";
import { keptBounds, MAX_FEATHER, type Rect } from "../model/cutout";
import { FileLibrary, makeThumbnail, type FileEntry } from "./files";
import { cropSource, ImageStore, MAX_IMPORT_SIDE, newId } from "./images";
import { importToLibrary, type ImportResult, type PastedPixels } from "./import";
import { PaintImage } from "../render/paint-image";
import { JpegFilter } from "./jpeg";
import { TextEditing } from "./text-editing";

export type ToolId = "move" | "scissors" | "brush" | "eraser" | "text" | "crop" | "eyedropper";

export interface ToolInfo {
  id: ToolId;
  label: string;
  key: string;
  /** Milestone that brings the tool, if it isn't available yet. */
  comingIn?: string;
}

export const TOOLS: readonly ToolInfo[] = [
  { id: "move", label: "Move", key: "V" },
  { id: "scissors", label: "Scissors", key: "S" },
  { id: "brush", label: "Brush", key: "B" },
  { id: "eraser", label: "Eraser", key: "E" },
  { id: "text", label: "Text", key: "T" },
  { id: "crop", label: "Crop", key: "C" },
  { id: "eyedropper", label: "Eyedropper", key: "I" },
];

export type Listener = () => void;

const NUDGE_MERGE_MS = 1000;
/** Painted tiles (256 × 256) read back from the GPU per idle frame. */
const SYNC_TILES_PER_FRAME = 4;

/** How strongly the hidden part of a cut-out shows while the Scissors tool edits it. */
export const SCISSORS_GHOST_ALPHA = 0.3;

export class Editor {
  private lastNudgeAt = -Infinity;
  readonly images = new ImageStore();
  readonly files = new FileLibrary();
  readonly history = new History(EMPTY_DOC, 200, (ids) => this.releaseImages(ids));
  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private gpu: { compositor: Compositor; screen: ScreenRenderer; timer: GpuTimer } | null = null;
  /** Frame timing in the status bar (Ctrl+Shift+F), for checking the speed targets. */
  private _frameTiming = false;
  private _cropGrid = false;
  private readonly frameStats = new FrameStats();

  private _view: ViewState = { zoom: 1, offsetX: 0, offsetY: 0 };
  /** While true the view re-fits on resize and when the canvas size changes. */
  private fitting = true;
  private _selected: LayerId | null = null;
  /** A selected Files panel entry. Only one thing is selected at a time: a file or a layer. */
  private _selectedFile: string | null = null;
  private _tool: ToolId = "move";
  private _preview: Doc | null = null;
  private _panelsHidden = false;
  private _newCanvasOpen = false;
  private _shortcutsOpen = false;
  private composited: Doc | null = null;
  private compositedGhost = "";
  /** compositor.generation right after our last composite, to notice composites by others. */
  private compositedGeneration = -1;
  private lastDocSize = "0x0";
  /** The project (M8): its name, its file when known, and what was last saved or opened. */
  private project: {
    name: string | null;
    path?: string;
    savedDoc: Doc;
    savedFiles: string;
    unknown?: Record<string, unknown>;
  } = { name: null, savedDoc: EMPTY_DOC, savedFiles: "" };
  /** A question on screen (unsaved changes, a newer file), answered by one of its buttons. */
  private _prompt: (Prompt & { answer: (value: string) => void }) | null = null;
  private shownTitle = "";
  /**
   * The layer Ctrl+C last copied (#119), with a signature of the picture of it put on the
   * clipboard, and how many times it has been pasted since. Holds the layer's images.
   */
  /**
   * The layer Ctrl+C copied (#119): its picture's signature, and the clipboard's stamp just
   * after copying where the system has one, so Ctrl+V can tell nothing replaced it without
   * reading the picture back.
   */
  private copied: { layer: Layer; signature: PictureSignature; stamp: ClipboardStamp; pastes: number } | null = null;
  /** The region the screen was last composited over, kept a while after it could shrink (#115). */
  private heldRegion: { region: Rect; doc: string; until: number } | null = null;
  private shrinkTimer: ReturnType<typeof setTimeout> | null = null;
  private frame = 0;
  private picking = false;
  /** A paste, copy or save is under way: another waits for it rather than racing it. */
  private exchanging = false;
  private syncing = false;
  private _message = "";
  private renderError = "";
  private readonly listeners = new Set<Listener>();
  /** Thumbnails for images made in the editor (e.g. by cropping), which have no file. */
  private readonly imageThumbs = new Map<ImageId, string>();
  readonly scissors = new ScissorsTool(this);
  readonly brush = new BrushTool(this);
  private readonly painter = new Painter(this);
  /** Creating and editing text layers, and the fonts they use. */
  readonly text: TextEditing = new TextEditing(this);
  /** JPEG-ified layer pixels ("needs more JPEG"), made off the main thread. */
  readonly jpeg = new JpegFilter({
    revisionOf: (id) => {
      const img = this.images.get(id);
      // Paint has its own revision; a text preview's pixels change by replace() (#73).
      return img ? (img instanceof PaintImage ? img.revision : this.images.revision(id)) : undefined;
    },
    readPixels: (id) => this.gpu?.compositor.readImage(id) ?? Promise.resolve(undefined),
    busy: (id) => this.painter.paintingImage(id),
    release: (id) => this.gpu?.compositor.releaseImage(id),
    changed: (error) => {
      if (error) this.setMessage(error);
      this.pixelsChanged();
    },
  });
  private _brushSettings: BrushSettings = { size: 30, hardness: 0.8, opacity: 1 };
  private _eraserSettings: BrushSettings = { size: 40, hardness: 0.5, opacity: 1 };
  private _color: readonly [number, number, number] = [255, 255, 255];
  private _altHeld = false;

  constructor() {
    this.canvas = document.createElement("canvas");
    this.canvas.dataset.testid = "canvas";
    const gl = this.canvas.getContext("webgl2", { alpha: false, antialias: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error("WebGL2 is not available");
    this.gl = gl;
    this.createGpu();

    // The GPU can drop the context (driver update or reset, sleep, GPU switch).
    // Rebuild everything from the image store when it comes back.
    this.canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.painter.abandon();
      this.gpu = null;
      this.composited = null;
      this.renderError = "Graphics reset, restoring…";
      this.emit();
    });
    this.canvas.addEventListener("webglcontextrestored", () => {
      this.renderError = "";
      this.createGpu();
      this.requestRender();
    });

    this.history.subscribe(() => {
      // A change that lands during a stroke (an import finishing): keep showing the stroke.
      if (this.painter.active) {
        const preview = this.painter.previewFor(this.doc);
        if (preview) this._preview = preview === this.doc ? null : preview;
        else this.cancelStroke();
      }
      this.text.documentChanged();
      if (this._selected && !findLayer(this.displayDoc, this._selected)) this._selected = null;
      this.requestRender();
    });
    new ResizeObserver(() => this.requestRender()).observe(this.canvas);
  }

  // ---- state -------------------------------------------------------------------------

  get doc(): Doc {
    return this.history.doc;
  }

  /** What is on screen: the document, or a live preview during a drag. */
  get displayDoc(): Doc {
    return this._preview ?? this.history.doc;
  }

  get view(): ViewState {
    return this._view;
  }

  get selectedId(): LayerId | null {
    return this._selected;
  }

  get selectedFileId(): string | null {
    return this._selectedFile;
  }

  get selectedLayer(): Layer | undefined {
    return this._selected ? findLayer(this.displayDoc, this._selected) : undefined;
  }

  /**
   * Composite options for the on-screen view only. While Scissors is active, the hidden
   * part of the selected layer's cut-out shows faintly so new shapes aren't drawn blind.
   * Export and copy never use these.
   */
  get viewOptions(): CompositeOptions {
    const layer = this._tool === "scissors" ? this.selectedLayer : undefined;
    return layer?.cutout ? { ghost: { layerId: layer.id, alpha: SCISSORS_GHOST_ALPHA } } : {};
  }

  get tool(): ToolId {
    return this._tool;
  }

  get panelsHidden(): boolean {
    return this._panelsHidden;
  }

  /** Frame timing is shown in the status bar (Ctrl+Shift+F). */
  get frameTiming(): boolean {
    return this._frameTiming;
  }

  /** The latest frame timings, while frame timing is on. */
  get frameSummary(): FrameSummary | null {
    return this._frameTiming ? this.frameStats.summary() : null;
  }

  /** Shows or hides frame timing in the status bar. Off, nothing is timed. */
  toggleFrameTiming(): void {
    this._frameTiming = !this._frameTiming;
    this.frameStats.clear();
    this.requestRender();
  }

  /** The Crop tool shows a rule-of-thirds grid inside the frame. */
  get cropGrid(): boolean {
    return this._cropGrid;
  }

  setCropGrid(on: boolean): void {
    this._cropGrid = on;
    this.requestRender();
  }

  /** The New canvas dialog is open (Ctrl+N, #85). */
  get newCanvasOpen(): boolean {
    return this._newCanvasOpen;
  }

  /** The shortcut sheet is open (? or F1, or the status bar's Shortcuts button). */
  get shortcutsOpen(): boolean {
    return this._shortcutsOpen;
  }

  get message(): string {
    return this._message;
  }

  get statusError(): string {
    return this.renderError;
  }

  get compositor(): Compositor {
    if (!this.gpu) throw new Error("Graphics are not available right now");
    return this.gpu.compositor;
  }

  /** The largest side the GPU can draw an image at (text images are capped at this, #79). */
  get maxTextureSide(): number {
    return this.gpu?.compositor.maxTextureSize ?? MAX_IMPORT_SIDE;
  }

  get maxImportSide(): number {
    return Math.min(MAX_IMPORT_SIDE, this.gpu?.compositor.maxTextureSize ?? MAX_IMPORT_SIDE);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    this.updateTitle();
    for (const l of this.listeners) l();
  }

  /** Tools call this when their on-canvas state (shown in the overlay) changes. */
  toolChanged(): void {
    this.emit();
  }

  setMessage(message: string): void {
    this._message = message;
    this.emit();
  }

  /** Ends the current run of merged edits, so the next edit is its own undo step. */
  breakCoalescing(): void {
    this.history.breakCoalescing();
  }

  select(id: LayerId | null): void {
    this._selectedFile = null;
    if (id === this._selected) return this.emit();
    this.scissors.cancel();
    // Selecting another layer ends text editing (which may select the finished layer).
    if (this.text.session && this.text.session.layer.id !== id) this.text.end();
    this.text.cancelPending();
    this._selected = id && findLayer(this.displayDoc, id) ? id : null;
    this.history.breakCoalescing();
    this.requestRender();
  }

  setTool(tool: ToolId): void {
    const info = TOOLS.find((t) => t.id === tool);
    if (info?.comingIn) {
      this.setMessage(`${info.label} arrives in ${info.comingIn}`);
      return;
    }
    if (tool !== this._tool) {
      this.scissors.cancel();
      this.brush.cancel();
      if (tool !== "text") this.text.end();
    }
    this._tool = tool;
    this.requestRender();
  }

  togglePanels(): void {
    this._panelsHidden = !this._panelsHidden;
    this.emit();
  }

  showNewCanvas(open: boolean): void {
    if (open === this._newCanvasOpen) return;
    if (open) {
      this.text.end();
      this.scissors.cancel();
    }
    this._newCanvasOpen = open;
    this.emit();
  }

  /**
   * Replaces the canvas with a blank one (#85): an ordinary image layer of that size, filled
   * with the colour or left transparent, so it moves, stretches and paints like any image.
   * One undo step brings the old canvas back.
   */
  async createCanvas(spec: NewCanvasSpec): Promise<void> {
    if (this.painter.active) return;
    // A new canvas starts a new, untitled project (M8): unsaved changes are asked about first.
    if (!(await this.confirmDiscard())) return;
    if (this.painter.active) return;
    if (this.project.name !== null) {
      this.project = { ...this.project, name: null };
      delete this.project.path;
      delete this.project.unknown;
      void forgetProjectPath();
    }
    const max = this.maxImportSide;
    const width = clampCanvasSide(spec.width, max, DEFAULT_NEW_CANVAS.width);
    const height = clampCanvasSide(spec.height, max, DEFAULT_NEW_CANVAS.height);
    const imageId = this.images.add({ width, height, data: blankPixels(width, height, spec.background) });
    const id = newId("layer");
    this._newCanvasOpen = false;
    this.commit(
      newCanvasCommand({
        kind: "image",
        id,
        name: canvasLayerName(spec.background),
        imageId,
        width,
        height,
        visible: true,
        opacity: 1,
        blendMode: "normal",
      }),
    );
    this._selected = id;
    this._selectedFile = null;
    // Fit the new canvas, even if it is the same size as the old one.
    this.lastDocSize = "";
    this._message = `New ${width} × ${height} canvas`;
    this.requestRender();
  }

  showShortcuts(open: boolean): void {
    if (open === this._shortcutsOpen) return;
    this._shortcutsOpen = open;
    this.emit();
  }

  // ---- history -----------------------------------------------------------------------

  commit(cmd: Command, coalesceKey?: string): void {
    // Text being typed exists only as a preview: finish it first, so it isn't lost and the
    // command sees it (text editing's own commits find no session here).
    this.text.end();
    this._preview = null;
    this.history.execute(cmd, coalesceKey);
  }

  /** Shows `doc` instead of the real document until commit() or cancelPreview(). */
  preview(doc: Doc): void {
    this._preview = doc;
    this.requestRender();
  }

  cancelPreview(): void {
    if (!this._preview) return;
    this._preview = null;
    this.requestRender();
  }

  previewLayer(id: LayerId, patch: LayerPatch): void {
    // Text being typed is finished first, so the change applies to it.
    this.text.end();
    this.preview(updateLayer(this.doc, id, patch));
  }

  undo(): void {
    if (this.painter.active) return;
    this.text.end();
    this.text.cancelPending();
    // Undo while drawing a shape drops the shape rather than an earlier edit.
    if (this.scissors.draft) return this.scissors.cancel();
    this._preview = null;
    this.history.undo();
  }

  redo(): void {
    if (this.painter.active) return;
    this.text.end();
    this.text.cancelPending();
    // Keep a shape in progress unless there is something to redo.
    if (this.scissors.draft && !this.history.canRedo) return;
    this.scissors.cancel();
    this._preview = null;
    this.history.redo();
  }

  // ---- files and placement -----------------------------------------------------------

  async openFiles(): Promise<ImportResult> {
    if (this.picking) return { added: [], failed: [] };
    this.picking = true;
    try {
      return await this.import(await pickOpenFiles());
    } finally {
      this.picking = false;
    }
  }

  /**
   * Adds files to the Files panel. With `place`, every file is also placed as a layer,
   * centred on `place.at` (a document point) or on the canvas. Without it, only the first
   * file is placed, and only if the canvas is empty.
   */
  async import(files: readonly (File | PastedPixels)[], place?: { at?: { x: number; y: number } }): Promise<ImportResult> {
    // A project among them is opened instead (M8); images with it are left out.
    const project = files.find((f): f is File => f instanceof File && isProjectName(f.name));
    if (project) {
      await this.openProject(project);
      return { added: [], failed: [] };
    }
    if (files.length === 0) return { added: [], failed: [] };
    this._message = "";
    const result = await importToLibrary(files, this.files, this.images, this.maxImportSide, () => this.emit());
    this._message = result.failed.length ? `Couldn't open: ${result.failed.join(", ")}` : "";
    if (place) this.placeFiles(result.added, isEmpty(this.doc) ? undefined : place.at);
    else if (isEmpty(this.doc) && result.added[0]) this.placeFiles([result.added[0]]);
    this.emit();
    return result;
  }

  // ---- projects (M8) ----------------------------------------------------------------

  /** The project's name ("icon"), or null before it's saved or opened. */
  get projectName(): string | null {
    return this.project.name;
  }

  /** Whether anything changed since the project was last saved or opened. */
  get unsavedChanges(): boolean {
    // Undo makes new objects for what it puts back, so the document is compared by value
    // (cheap: unchanged layers are the same objects).
    return !sameValue(this.displayDoc, this.project.savedDoc) || this.filesKey() !== this.project.savedFiles || this.text.editing;
  }

  /** The question on screen, if any. */
  get prompt(): Prompt | null {
    return this._prompt;
  }

  /** Answers the question on screen with one of its buttons' values. */
  answerPrompt(value: string): void {
    const p = this._prompt;
    if (!p) return;
    this._prompt = null;
    this.emit();
    p.answer(value);
  }

  /** Shows a question and waits for its answer (a button's value, or "cancel" for Escape). */
  ask(prompt: Prompt): Promise<string> {
    this._prompt?.answer("cancel");
    return new Promise((resolve) => {
      this._prompt = { ...prompt, answer: resolve };
      this.emit();
    });
  }

  /**
   * Ctrl+Shift+S: saves the project as a `.meme` file. The first time it asks where; after
   * that it saves over the project's file. Resolves to whether it was saved.
   */
  async saveProject(): Promise<boolean> {
    if (this.painter.active) return false;
    this.text.end();
    let saved = false;
    await this.exchange("save the project", async () => {
      if (isEmpty(this.doc) && this.files.list.length === 0) {
        this.setMessage("Nothing to save yet: open an image first");
        return;
      }
      const doc = this.doc;
      const files = this.files.list;
      const data = await buildProject({
        doc,
        files,
        app: `Make-A-Meme ${APP_VERSION}`,
        ...(this.project.unknown ? { unknown: this.project.unknown } : {}),
        image: (id) => this.images.get(id),
        sync: (id) => this.compositor.syncTiles(id),
      });
      const name = this.project.name ?? "meme";
      const written = await saveProjectFile(data, `${name}${PROJECT_EXTENSION}`, this.project.path);
      if (!written) return;
      const fileName = written.split(/[\\/]/).pop() ?? written;
      this.project = {
        ...this.project,
        name: fileName.replace(/\.meme$/i, ""),
        path: written,
        savedDoc: doc,
        savedFiles: this.filesKeyOf(files),
      };
      saved = true;
      this.setMessage(`Saved the project ${fileName}`);
    });
    return saved;
  }

  /**
   * Opens a `.meme` project, replacing the document, the Files panel and the undo history.
   * Asks first if there are unsaved changes. A file that can't be read changes nothing.
   */
  async openProject(file: File): Promise<boolean> {
    if (this.painter.active) return false;
    if (!(await this.confirmDiscard())) return false;
    let opened = false;
    await this.exchange("open the project", async () => {
      let read: Awaited<ReturnType<typeof readProject>>;
      try {
        read = await readProject(new Uint8Array(await file.arrayBuffer()));
      } catch (err) {
        this.setMessage(`Couldn't open ${file.name}: ${err instanceof ProjectError || err instanceof Error ? err.message : String(err)}`);
        return;
      }
      if (read.project.newer) {
        const answer = await this.ask({
          title: "Made by a newer Make-A-Meme",
          message: `${file.name} was saved by a newer version of Make-A-Meme. Some of it may not show, and saving it here keeps what this version can't show. Update Make-A-Meme to see all of it.`,
          buttons: [
            { label: "Open anyway", value: "open" },
            { label: "Cancel", value: "cancel" },
          ],
        });
        if (answer !== "open") {
          for (const src of read.sources.values()) if (src instanceof ImageBitmap) src.close();
          return;
        }
      }
      await this.loadProject(read, file);
      opened = true;
    });
    return opened;
  }

  /** Before the window closes: asks about unsaved changes. Resolves to whether it may close. */
  async canClose(): Promise<boolean> {
    return this.confirmDiscard();
  }

  /**
   * With unsaved changes, asks whether to save them first. Resolves to true to go on (saved,
   * or the user chose not to), false to stop (cancelled, or the save didn't happen).
   */
  private async confirmDiscard(): Promise<boolean> {
    if (!this.unsavedChanges) return true;
    const answer = await this.ask({
      title: "Save the project first?",
      message: `${this.project.name ?? "This meme"} has changes that aren't saved. If you don't save them, its layers are lost.`,
      buttons: [
        { label: "Save", value: "save", primary: true },
        { label: "Don't save", value: "discard" },
        { label: "Cancel", value: "cancel" },
      ],
    });
    if (answer === "save") return this.saveProject();
    return answer === "discard";
  }

  private async loadProject(read: Awaited<ReturnType<typeof readProject>>, file: File): Promise<void> {
    const { project, sources, missing } = read;
    this.text.end();
    this.text.cancelPending();
    this.scissors.cancel();
    const before = this.imageHolders();
    // Images into the store, by their names in the zip.
    const ids = new Map<string, ImageId>();
    for (const [n, src] of sources) ids.set(n, this.images.add(src));
    const layerBySize = new Map<string, { width: number; height: number }>();
    for (const l of project.doc.layers) if (l.kind === "image") layerBySize.set(l.imageId, l);
    for (const n of missing) {
      const size = layerBySize.get(n);
      // A missing picture shows as an empty layer of its size; a missing mask is dropped.
      if (size) ids.set(n, this.images.add({ width: size.width, height: size.height, data: new Uint8Array(size.width * size.height * 4) }));
    }
    // A mask of the wrong size can't be drawn: dropped.
    let layers = withImageIds(project.doc.layers, ids).map((l) => {
      if (l.kind !== "image" || !l.maskId) return l;
      const m = this.images.get(l.maskId);
      if (m && m.width === l.width && m.height === l.height) return l;
      const { maskId: _dropped, ...rest } = l;
      return rest;
    });
    // Text is drawn again from its words and style.
    layers = await Promise.all(layers.map((l) => (isTextLayer(l) ? this.text.restore(l) : l)));
    const doc: Doc = { ...project.doc, layers };
    // The Files panel, with the file ids layers refer to.
    for (const f of this.files.clear()) if (f.thumbUrl) URL.revokeObjectURL(f.thumbUrl);
    for (const f of project.files) {
      const imageId = ids.get(f.image);
      const src = imageId ? this.images.get(imageId) : undefined;
      if (!imageId || !src) continue;
      const entry = { id: f.id, name: f.name, imageId, width: src.width, height: src.height };
      this.files.insert(entry, this.files.list.length);
      if (typeof ImageBitmap !== "undefined" && src instanceof ImageBitmap) {
        makeThumbnail(src)
          .then((url) => (this.files.setThumb(entry.id, url) ? this.emit() : URL.revokeObjectURL(url)))
          .catch(() => {});
      }
    }
    this._preview = null;
    this._selected = null;
    this._selectedFile = null;
    this.history.reset(doc);
    // Free what only the old project held, and anything read that isn't used (a mask that
    // didn't fit its layer).
    const now = this.imageHolders();
    this.releaseImages([...before, ...ids.values()].filter((id) => !now.has(id)));
    const name = file.name.replace(/\.meme$/i, "");
    const path = pathOf(file);
    const canSaveBack = path ? await useProjectPath(path) : false;
    if (!canSaveBack) await forgetProjectPath();
    this.project = {
      name,
      ...(canSaveBack ? { path } : {}),
      savedDoc: doc,
      savedFiles: this.filesKey(),
      ...(project.unknown ? { unknown: project.unknown } : {}),
    };
    this.lastDocSize = "";
    this.setMessage(missing.length ? `Opened ${name}, but ${missing.length} picture${missing.length === 1 ? " is" : "s are"} missing from the file: ${missing.join(", ")}` : `Opened ${name}`);
    this.requestRender();
  }

  private filesKey(): string {
    return this.filesKeyOf(this.files.list);
  }

  private filesKeyOf(files: readonly FileEntry[]): string {
    return files.map((f) => f.id).join("|");
  }

  /** The window title: the project's name, with • for unsaved changes. */
  private updateTitle(): void {
    const base = appTitle();
    const name = this.project.name;
    const title = name || this.unsavedChanges ? `${this.unsavedChanges ? "• " : ""}${name ?? "Untitled"} - ${base}` : base;
    if (title === this.shownTitle) return;
    this.shownTitle = title;
    void setWindowTitle(title);
  }

  // ---- clipboard and saving ----------------------------------------------------------

  /**
   * Ctrl+V: an image (or image files copied in the file manager) is added to the Files
   * panel and placed as a new layer, centred; on an empty canvas it becomes the canvas.
   * Text is never pasted here: only a text box being edited takes it (#66).
   */
  async paste(): Promise<void> {
    await this.exchange("paste", async () => {
      // The copied layer is still on the clipboard: paste it at once. Reading a big picture
      // back from the system clipboard takes a moment, so it's skipped when the clipboard's
      // stamp says nothing replaced it.
      const copied = this.copied;
      if (copied && copied.stamp !== null && !isEmpty(this.doc) && (await clipboardStamp()) === copied.stamp) {
        this.pasteCopiedLayer();
        return;
      }
      const content = await readClipboard();
      if (copied && !isEmpty(this.doc)) {
        const image = await pictureOf(content, copied.signature);
        if (image && matchesSignature(copied.signature, image)) {
          this.pasteCopiedLayer();
          return;
        }
      }
      if (content.kind === "none") {
        this.setMessage("Nothing to paste: copy an image first");
        return;
      }
      const items = content.kind === "pixels" ? [{ name: "Pasted image", pixels: content.image }] : content.files;
      const result = await this.import(items, {});
      if (result.added.length && !result.failed.length) this.setMessage(result.added.length === 1 ? "Pasted an image" : `Pasted ${result.added.length} images`);
    });
  }

  /**
   * Ctrl+C (#119): copies the selected layer, or the finished meme if no layer is selected.
   * Ctrl+Shift+C and the Copy button always copy the meme (copyImage).
   */
  async copy(): Promise<void> {
    if (this.selectedLayer) return this.copyLayer();
    return this.copyImage();
  }

  /**
   * Puts a picture of the selected layer on the clipboard, at the layer's own size, and keeps
   * the layer, so Ctrl+V in Make-A-Meme pastes it back as a real layer (text stays text).
   */
  async copyLayer(): Promise<void> {
    await this.exchange("copy", async () => {
      const layer = this.selectedLayer;
      if (!layer) return;
      const pixels = this.layerPixels(layer);
      if (!pixels) {
        this.setMessage("Nothing to copy: the layer is empty");
        return;
      }
      const stamp = await writeClipboardImage(pixels, () => encodeImage(pixels, "png"));
      this.setCopied({ layer, signature: signatureOf(pixels), stamp, pastes: 0 });
      this.setMessage(`Copied the layer (${pixels.width} × ${pixels.height}). Ctrl+V pastes it; Ctrl+Shift+C copies the meme`);
    });
  }

  /** The layer drawn on its own (shown even if hidden), over its own bounds, as it looks in the meme. */
  private layerPixels(layer: Layer): RgbaImage | null {
    const b = layerBounds(layer.transform, layer.width, layer.height);
    const max = this.maxTextureSide;
    const x = Math.floor(b.minX);
    const y = Math.floor(b.minY);
    const width = Math.min(max, Math.ceil(b.maxX) - x);
    const height = Math.min(max, Math.ceil(b.maxY) - y);
    if (width <= 0 || height <= 0) return null;
    const alone: Doc = { ...this.doc, layers: [{ ...layer, visible: true }] };
    const pixels = this.compositor.readPixels(alone, { region: { x, y, width, height } });
    this.composited = null;
    this.requestRender();
    return pixels.width && pixels.height ? pixels : null;
  }

  /**
   * Ctrl+V with the picture Ctrl+C put there still on the clipboard: pastes the copied layer
   * itself, above the selected layer, 10 px further down and right each time.
   */
  private pasteCopiedLayer(): void {
    const copied = this.copied;
    if (!copied) return;
    copied.pastes++;
    const t = copied.layer.transform;
    const shift = 10 * copied.pastes;
    const layer: Layer = {
      ...copied.layer,
      id: newId("layer"),
      name: `${copied.layer.name} copy`,
      transform: { ...t, x: t.x + shift, y: t.y + shift },
    };
    const above = this._selected ? layerIndex(this.doc, this._selected) : -1;
    this.text.end();
    this.commit(addLayerCommand(layer, above >= 0 ? above + 1 : undefined, "Paste layer"));
    this._selected = layer.id;
    this._selectedFile = null;
    this.setMessage(`Pasted ${copied.layer.name}`);
  }

  /** Swaps the copied layer, freeing images only the old one held. */
  private setCopied(next: Editor["copied"]): void {
    const old = this.copied ? referencedImages({ ...EMPTY_DOC, layers: [this.copied.layer] }) : null;
    this.copied = next;
    if (!old) return;
    const held = this.imageHolders();
    this.releaseImages([...old].filter((id) => !held.has(id)));
  }

  /** Ctrl+Shift+C: puts the finished meme on the clipboard, at canvas size or as the crop frame takes it. */
  async copyImage(): Promise<void> {
    await this.exchange("copy", async () => {
      const pixels = await this.exportPixels();
      if (!pixels) return;
      await writeClipboardImage(pixels, () => encodeImage(pixels, "png"));
      this.setMessage(`Copied the meme (${pixels.width} × ${pixels.height}${isCropped(this.doc) ? ", cropped" : ""})`);
    });
  }

  /** Ctrl+S: saves the finished meme as PNG or JPEG, by the extension picked in the Save dialog. */
  async save(): Promise<void> {
    await this.exchange("save", async () => {
      if (isEmpty(this.doc)) {
        this.setMessage("Nothing to save yet: open an image first");
        return;
      }
      const path = await pickSavePath("meme.png");
      if (!path) return;
      const pixels = await this.exportPixels();
      if (!pixels) return;
      const written = await writeSavedFile(path, await encodeImage(pixels, formatOfName(path)));
      this.setMessage(`Saved ${written.split(/[\\/]/).pop() ?? written} (${pixels.width} × ${pixels.height}${isCropped(this.doc) ? ", cropped" : ""})`);
    });
  }

  private async exchange(what: string, run: () => Promise<void>): Promise<void> {
    if (this.exchanging) return;
    this.exchanging = true;
    try {
      await run();
    } catch (err) {
      this.setMessage(`Couldn't ${what}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.exchanging = false;
    }
  }

  /**
   * The finished meme as straight-alpha pixels, drawn without view aids: the canvas, or
   * what the crop frame takes when it's on.
   * Waits for layers whose JPEG-ify is still being made, so the export has it too.
   */
  private async exportPixels(): Promise<RgbaImage | null> {
    if (isEmpty(this.doc)) {
      this.setMessage("Nothing to copy yet: open an image first");
      return null;
    }
    // What the crop frame takes, if it's on (#102); otherwise the canvas.
    let pixels = this.compositor.readPixels(this.doc, { region: outputRect(this.doc) });
    for (let i = 0; i < 3 && !this.jpeg.idle; i++) {
      await this.jpeg.settled();
      pixels = this.compositor.readPixels(this.doc, { region: outputRect(this.doc) });
    }
    // readPixels composited without view aids; draw the view again.
    this.composited = null;
    this.requestRender();
    return pixels;
  }

  /** Selects a Files panel entry (and no layer), so Delete removes it. */
  selectFile(fileId: string | null): void {
    const id = fileId && this.files.get(fileId) ? fileId : null;
    if (id) this.select(null);
    this._selectedFile = id;
    this.emit();
  }

  /**
   * Removes a file from the Files panel together with every layer placed from it, as one
   * undo step: Ctrl+Z brings both back. Its pixels are freed once undo can't reach it.
   */
  removeFile(fileId: string | null = this._selectedFile): void {
    if (!fileId) return;
    const list = this.files.list;
    const i = list.findIndex((f) => f.id === fileId);
    const file = list[i];
    if (!file) return;
    const layersBefore = this.doc.layers.length;
    this.commit(
      removeFileCommand(file, i, {
        remove: (f) => {
          this.files.remove(f.id);
          // Keep the thumbnail while undo can bring the file back; freed with its pixels.
          if (f.thumbUrl && !this.imageThumbs.has(f.imageId)) this.imageThumbs.set(f.imageId, f.thumbUrl);
        },
        insert: (f, index) => {
          this.files.insert(f, index);
          if (this.imageThumbs.get(f.imageId) === f.thumbUrl) this.imageThumbs.delete(f.imageId);
        },
      }),
    );
    if (this._selectedFile === fileId) {
      const rest = this.files.list;
      this._selectedFile = rest[Math.min(i, rest.length - 1)]?.id ?? null;
    }
    const n = layersBefore - this.doc.layers.length;
    this._message = n ? `Removed ${file.name} and ${n === 1 ? "its layer" : `its ${n} layers`}` : `Removed ${file.name}`;
    this.emit();
  }

  placeFile(fileId: string, at?: { x: number; y: number }): void {
    const file = this.files.get(fileId);
    if (file) this.placeFiles([file], at);
  }

  /**
   * Places a file where it was dropped, given in client (window) coordinates. Onto an empty
   * canvas it becomes the canvas, as with a double-click.
   */
  placeFileAt(fileId: string, clientX: number, clientY: number): void {
    const r = this.canvas.getBoundingClientRect();
    const [x, y] = screenToDoc(this._view, clientX - r.left, clientY - r.top);
    this.placeFile(fileId, isEmpty(this.doc) ? undefined : { x, y });
  }

  private placeFiles(files: readonly FileEntry[], at?: { x: number; y: number }): void {
    if (files.length === 0) return;
    const commands = files.map((f) =>
      importImageCommand(
        {
          kind: "image",
          id: newId("layer"),
          name: f.name,
          imageId: f.imageId,
          fileId: f.id,
          width: f.width,
          height: f.height,
          visible: true,
          opacity: 1,
          blendMode: "normal",
        },
        at,
      ),
    );
    this.commit(commands.length === 1 ? commands[0]! : compositeCommand(`Place ${commands.length} images`, commands));
    this._selected = this.doc.layers.at(-1)?.id ?? null;
    this._selectedFile = null;
    this.emit();
  }

  thumbFor(imageId: ImageId): string | undefined {
    return this.files.byImage(imageId)?.thumbUrl ?? this.imageThumbs.get(imageId);
  }

  /** A layer's thumbnail. A painted layer shows the file it came from (without the paint). */
  layerThumb(layer: Layer): string | undefined {
    return this.thumbFor(layer.imageId) ?? (layer.fileId ? this.files.get(layer.fileId)?.thumbUrl : undefined);
  }

  // ---- layer actions -----------------------------------------------------------------

  updateLayer(id: LayerId, patch: LayerPatch, label: string, coalesceKey?: string): void {
    if (!findLayer(this.doc, id)) return;
    this.commit(updateLayerCommand(id, patch, label), coalesceKey);
  }

  deleteLayer(id: LayerId | null = this._selected): void {
    this.text.end();
    if (!id || !findLayer(this.doc, id)) return;
    const i = layerIndex(this.doc, id);
    this.commit(removeLayerCommand(id));
    const layers = this.doc.layers;
    this._selected = layers[Math.min(i, layers.length - 1)]?.id ?? null;
    this.emit();
  }

  duplicateLayer(id: LayerId | null = this._selected): void {
    this.text.end();
    if (!id || !findLayer(this.doc, id)) return;
    const copyId = newId("layer");
    this.commit(duplicateLayerCommand(id, copyId));
    this._selected = copyId;
    this.emit();
  }

  /** Moves a layer to `index`, counted from the bottom of the stack. */
  reorderLayer(id: LayerId, index: number): void {
    const from = layerIndex(this.doc, id);
    const to = Math.max(0, Math.min(index, this.doc.layers.length - 1));
    if (from < 0 || from === to) return;
    this.commit(reorderLayerCommand(id, to));
  }

  /** Moves the selected layer one step up (+1) or down (-1) the stack. */
  raiseSelected(delta: 1 | -1): void {
    if (!this._selected) return;
    this.reorderLayer(this._selected, layerIndex(this.doc, this._selected) + delta);
  }

  nudgeSelected(dx: number, dy: number): void {
    const layer = this._selected ? findLayer(this.doc, this._selected) : undefined;
    if (!layer) return;
    // A burst of nudges is one undo step; a pause of a second starts a new one.
    const now = performance.now();
    if (now - this.lastNudgeAt > NUDGE_MERGE_MS) this.history.breakCoalescing();
    this.lastNudgeAt = now;
    this.updateLayer(layer.id, { transform: translate(layer.transform, dx, dy) }, "Nudge layer", `nudge:${layer.id}`);
  }

  flipSelected(axis: "x" | "y"): void {
    const layer = this._selected ? findLayer(this.doc, this._selected) : undefined;
    if (!layer) return;
    this.updateLayer(layer.id, { transform: flip(layer.transform, axis) }, axis === "x" ? "Flip horizontal" : "Flip vertical");
  }

  /** Back to 100% size, no rotation, no flip; the layer stays where it is. */
  resetTransform(): void {
    const layer = this._selected ? findLayer(this.doc, this._selected) : undefined;
    if (!layer) return;
    const t = layer.transform;
    this.updateLayer(layer.id, { transform: { ...t, scaleX: 1, scaleY: 1, rotation: 0 } }, "Reset transform");
  }

  // ---- cut-out ------------------------------------------------------------------------

  /** Live feather while dragging the slider; `commit` makes it an undo step. */
  setFeather(feather: number, commit: boolean): void {
    const layer = this.selectedLayer;
    if (!layer?.cutout) return;
    const cutout = { ...layer.cutout, feather: Math.max(0, Math.min(MAX_FEATHER, feather)) };
    if (commit) this.updateLayer(layer.id, { cutout }, "Feather cut-out", `feather:${layer.id}`);
    else this.previewLayer(layer.id, { cutout });
  }

  setCutoutInverted(invert: boolean): void {
    const layer = this.selectedLayer;
    if (!layer?.cutout) return;
    this.updateLayer(layer.id, { cutout: { ...layer.cutout, invert } }, invert ? "Invert cut-out" : "Un-invert cut-out");
  }

  removeCutout(): void {
    const layer = this.selectedLayer;
    if (!layer?.cutout) return;
    this.scissors.cancel();
    this.updateLayer(layer.id, { cutout: undefined }, "Remove cut-out");
  }

  /** Trims the selected layer to its cut-out's bounds. Nothing moves on the canvas. */
  async cropToCutout(): Promise<void> {
    const layer = this.selectedLayer;
    const rect = layer?.cutout && keptBounds(layer.cutout, layer.width, layer.height);
    const source = layer && this.images.get(layer.imageId);
    if (!layer || !rect || !source) return;
    if (rect.width === layer.width && rect.height === layer.height) {
      this.setMessage("The cut-out already fills the layer");
      return;
    }
    this.scissors.cancel();
    // Painted pixels and the eraser's mask edit may still be on the GPU: bring them back.
    this.compositor.syncTiles(layer.imageId, rect);
    if (layer.maskId) this.compositor.syncTiles(layer.maskId, rect);
    const cropped = await cropSource(source, rect);
    // The layer may have changed while the pixels were being copied.
    if (findLayer(this.doc, layer.id) !== layer) {
      if (cropped instanceof ImageBitmap) cropped.close();
      return;
    }
    // The eraser's mask edit is trimmed with the pixels.
    const edit = layer.maskId ? this.images.get(layer.maskId) : undefined;
    const maskId = edit instanceof PaintImage ? this.images.add(edit.crop(rect)) : undefined;
    const imageId = this.images.add(cropped);
    if (cropped instanceof ImageBitmap) {
      void makeThumbnail(cropped).then((url) => {
        if (!this.images.get(imageId)) return URL.revokeObjectURL(url);
        this.imageThumbs.set(imageId, url);
        this.emit();
      });
    }
    this.commit(cropLayerCommand(layer.id, imageId, rect, maskId));
  }

  // ---- brush, eraser and eyedropper ---------------------------------------------------

  /** True while Alt is held: the Brush picks colours and the Eraser restores. */
  get altHeld(): boolean {
    return this._altHeld;
  }

  setAltHeld(held: boolean): void {
    if (held === this._altHeld) return;
    this._altHeld = held;
    this.emit();
  }

  get brushSettings(): BrushSettings {
    return this._brushSettings;
  }

  get eraserSettings(): BrushSettings {
    return this._eraserSettings;
  }

  /** The brush colour as straight sRGB bytes. */
  get brushColor(): readonly [number, number, number] {
    return this._color;
  }

  /** The brush colour as #rrggbb. */
  get brushColorHex(): string {
    return `#${this._color.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
  }

  setBrushSettings(patch: Partial<BrushSettings>): void {
    this._brushSettings = clampSettings({ ...this._brushSettings, ...patch });
    this.emit();
  }

  setEraserSettings(patch: Partial<BrushSettings>): void {
    this._eraserSettings = clampSettings({ ...this._eraserSettings, ...patch });
    this.emit();
  }

  /** Sets the brush colour from #rrggbb. */
  setBrushColor(hex: string): void {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
    if (!m) return;
    this._color = [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)];
    this.emit();
  }

  /** `[` and `]`: steps the active tool's size down or up. */
  stepBrushSize(direction: -1 | 1): void {
    const eraser = this._tool === "eraser";
    const size = (eraser ? this._eraserSettings : this._brushSettings).size;
    const step = size < 10 ? 1 : size < 50 ? 5 : Math.round(size * 0.15);
    const next = { size: size + direction * step };
    if (eraser) this.setEraserSettings(next);
    else this.setBrushSettings(next);
  }

  /** Sets the brush colour from the canvas at a document point. */
  pickColor(x: number, y: number): void {
    let px: [number, number, number, number] | null = null;
    try {
      px = this.compositor.samplePixel(this.doc, x, y);
    } catch (err) {
      this.setMessage(`Couldn't pick a colour: ${(err as Error).message}`);
      return;
    }
    // samplePixel composited without view aids; draw the view again.
    this.composited = null;
    if (!px || px[3] === 0) {
      this._message = "Nothing to pick there";
    } else {
      this._color = [px[0], px[1], px[2]];
      this._message = `Colour ${this.brushColorHex}`;
    }
    this.requestRender();
  }

  /**
   * Starts a stroke at a document point. The brush paints the selected layer, or a new
   * Paint layer with none selected; the eraser uses the selected layer or the topmost one
   * under the point.
   */
  beginStroke(kind: StrokeKind, at: { x: number; y: number }): boolean {
    if (isEmpty(this.doc)) {
      this.setMessage("Open an image first");
      return false;
    }
    this._selectedFile = null;
    let layer = this._selected ? findLayer(this.doc, this._selected) : undefined;
    if (!layer && kind !== "paint") {
      const id = this.hitTest(at.x, at.y);
      layer = id ? findLayer(this.doc, id) : undefined;
      if (!layer) {
        this.setMessage("Click a layer to erase it");
        return false;
      }
      this.select(layer.id);
    }
    if (layer && !layer.visible) {
      this.setMessage("The selected layer is hidden");
      return false;
    }
    if (isTextLayer(layer)) {
      // Text is redrawn from its words, so paint goes on a layer of its own.
      if (kind !== "paint") {
        this.setMessage("The Eraser doesn't work on text layers yet");
        return false;
      }
      layer = undefined;
    }
    const settings = kind === "paint" ? this._brushSettings : this._eraserSettings;
    let painted;
    try {
      painted = this.painter.begin(kind, layer ?? null, settings, this._color);
    } catch (err) {
      this.setMessage(`Can't paint: ${(err as Error).message}`);
      return false;
    }
    if (!painted) return false;
    this._message = "";
    this._selected = painted.id;
    this.history.breakCoalescing();
    this.emit();
    return true;
  }

  strokeDabs(points: readonly { x: number; y: number }[]): void {
    if (!this.gpu) return;
    this.painter.dabs(points);
  }

  endStroke(): void {
    if (this.gpu) {
      try {
        this.painter.end();
      } catch (err) {
        this.painter.abandon();
        this.setMessage(`Can't paint: ${(err as Error).message}`);
      }
    } else {
      this.painter.abandon();
    }
    if (this._selected && !findLayer(this.doc, this._selected)) this._selected = null;
    this.scheduleSync();
    this.emit();
  }

  cancelStroke(): void {
    if (this.gpu) this.painter.cancel();
    else this.painter.abandon();
    if (this._selected && !findLayer(this.doc, this._selected)) this._selected = null;
    this.emit();
  }

  /**
   * Brings painted pixels back from the GPU a few tiles per frame while idle, so their CPU
   * copy (undo, recovery after a graphics reset) catches up without a long pause.
   */
  private scheduleSync(): void {
    if (this.syncing) return;
    this.syncing = true;
    const step = () => {
      const gpu = this.gpu;
      let more = false;
      try {
        more = !!gpu && !this.gl.isContextLost() && gpu.compositor.syncSome(SYNC_TILES_PER_FRAME);
      } catch {
        more = false;
      }
      if (more) requestAnimationFrame(step);
      else this.syncing = false;
    };
    requestAnimationFrame(step);
  }

  /** The topmost layer with a visible pixel at a document point. */
  hitTest(x: number, y: number): LayerId | undefined {
    return hitTestLayers(this.doc, x, y, (id, lx, ly) => this.maskEditAt(id, lx, ly));
  }

  /**
   * The eraser's mask edit value (0..255, 128 = no change) at a point in a layer's own
   * pixels, for hit testing. Undefined where the layer has none.
   */
  maskEditAt(maskId: ImageId, lx: number, ly: number): number | undefined {
    const img = this.images.get(maskId);
    if (!(img instanceof PaintImage)) return undefined;
    const v = img.valueAt(lx, ly);
    if (v !== undefined || !this.gpu) return v;
    // That tile is only on the GPU so far: read it back now (one small tile).
    this.gpu.compositor.syncTiles(maskId, { x: Math.floor(lx), y: Math.floor(ly), width: 1, height: 1 });
    return img.valueAt(lx, ly);
  }

  /** The brush changed pixels outside the document: draw again. */
  pixelsChanged(): void {
    this.composited = null;
    this.requestRender();
  }

  // ---- crop frame (#102) -------------------------------------------------------------

  /** The crop frame: the document's, or an unused one around the canvas. Previews included. */
  get cropFrame(): CropFrame {
    return cropFrameOf(this.displayDoc);
  }

  /** Shows the frame at `frame` while a handle is dragged, until setCrop() or cancelPreview(). */
  previewCrop(frame: CropFrame): void {
    this.text.end();
    this.preview({ ...this.doc, crop: frame });
  }

  /** Sets the crop frame as one undo step. The first change makes a frame, turned on. */
  setCrop(frame: Omit<CropFrame, "enabled"> & { enabled?: boolean }, label: string): void {
    if (isEmpty(this.doc) || this.painter.active) return this.cancelPreview();
    this.text.end();
    const max = this.maxTextureSide;
    const next: CropFrame = {
      x: Math.round(frame.x),
      y: Math.round(frame.y),
      width: clampCropSide(frame.width, max),
      height: clampCropSide(frame.height, max),
      enabled: frame.enabled ?? this.doc.crop?.enabled ?? true,
    };
    if (sameFrame(next, this.doc.crop)) return this.cancelPreview();
    this.commit(setCropCommand(next, label));
  }

  /** Turns the crop frame on or off. It keeps its size and place either way. */
  toggleCrop(): void {
    const frame = cropFrameOf(this.doc);
    this.setCrop({ ...frame, enabled: !frame.enabled }, frame.enabled ? "Turn crop frame off" : "Turn crop frame on");
  }

  /** Puts the crop frame back around the canvas. On or off stays as it was. */
  resetCrop(): void {
    this.setCrop({ ...canvasRect(this.doc), enabled: cropFrameOf(this.doc).enabled }, "Reset crop frame");
  }

  /** Width and height typed in the Crop tool's options; the top-left corner stays. */
  setCropSize(width: number, height: number): void {
    const frame = cropFrameOf(this.doc);
    this.setCrop({ ...frame, width, height, enabled: this.doc.crop ? frame.enabled : true }, "Resize crop frame");
  }

  // ---- view --------------------------------------------------------------------------

  setView(view: ViewState): void {
    this.fitting = false;
    this._view = view;
    this.requestRender();
  }

  zoomBy(factor: number, sx?: number, sy?: number): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.setView(zoomAt(this._view, factor, sx ?? w / 2, sy ?? h / 2));
  }

  /** Fits the whole document in the window (enlarging small images too). */
  fitToWindow(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const out = outputRect(this.doc);
    this.setView(atRect(fitView(out.width, out.height, w, h, true), out));
  }

  actualSize(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const out = outputRect(this.doc);
    this.setView(atRect(centered(out.width, out.height, w, h, clampZoom(1)), out));
  }

  // ---- rendering ---------------------------------------------------------------------

  requestRender(): void {
    this.emit();
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  /** Renders immediately. Exposed for tests. */
  render(): void {
    const gpu = this.gpu;
    if (!gpu || this.gl.isContextLost()) return;
    if (!this._frameTiming) return this.draw(gpu);
    const t0 = performance.now();
    gpu.timer.begin();
    this.draw(gpu);
    gpu.timer.end();
    this.frameStats.record(t0, performance.now() - t0);
    gpu.timer.poll((ms) => this.frameStats.recordGpu(ms));
  }

  private draw(gpu: NonNullable<Editor["gpu"]>): void {
    const doc = this.displayDoc;
    const { clientWidth, clientHeight } = this.canvas;
    const size = `${doc.width}x${doc.height}`;
    if (size !== this.lastDocSize) {
      this.lastDocSize = size;
      this.fitting = true;
    }
    if (this.fitting) this._view = fitView(doc.width, doc.height, clientWidth, clientHeight);
    try {
      const region = this.screenRegion(doc, viewRegion(doc, this.maxTextureSide), size);
      const options = { ...this.viewOptions, region };
      const ghostKey = `${options.ghost ? `${options.ghost.layerId}:${options.ghost.alpha}` : ""}|${region.x},${region.y},${region.width},${region.height}`;
      if (
        doc !== this.composited ||
        ghostKey !== this.compositedGhost ||
        gpu.compositor.generation !== this.compositedGeneration
      ) {
        this.composited = doc;
        this.compositedGhost = ghostKey;
        gpu.compositor.composite(doc, options);
        this.compositedGeneration = gpu.compositor.generation;
        this.jpeg.sweep();
      }
      this.renderError = "";
      gpu.screen.draw(gpu.compositor.lastResult, this._view, {
        region: gpu.compositor.lastRegion,
        output: outputRect(doc),
        dim: this._tool === "crop" ? CROP_DIM : OUTSIDE_DIM,
      });
    } catch (err) {
      // e.g. not enough GPU memory for a huge canvas. Keep the app usable and say why.
      this.renderError = `Can't display this image: ${(err as Error).message}`;
      gpu.screen.draw(null, this._view);
    }
    this.emit();
  }

  /**
   * The region to composite the screen over: `want` when it grows, but a smaller `want` only
   * once it has been enough for REGION_HOLD_MS (#115). A drag that crosses the canvas edge
   * back and forth would otherwise resize, and so reallocate, the full-size buffers on every
   * crossing; Windows frees those lazily, so memory climbed by gigabytes during the drag.
   */
  private screenRegion(doc: Doc, want: Rect, docSize: string): Rect {
    const now = performance.now();
    const held = this.heldRegion;
    if (held && held.doc === docSize && contains(held.region, want) && !sameRect(held.region, want)) {
      if (now < held.until) {
        this.scheduleShrink(held.until - now);
        return held.region;
      }
    }
    if (!held || held.doc !== docSize || !sameRect(held.region, want)) {
      this.heldRegion = { region: want, doc: docSize, until: now + REGION_HOLD_MS };
    } else {
      held.until = now + REGION_HOLD_MS;
    }
    return want;
  }

  private scheduleShrink(ms: number): void {
    if (this.shrinkTimer !== null) return;
    this.shrinkTimer = setTimeout(() => {
      this.shrinkTimer = null;
      this.requestRender();
    }, ms + 16);
  }

  private createGpu(): void {
    this.gpu = {
      compositor: new Compositor(
        this.gl,
        (id) => this.images.get(id) ?? this.jpeg.image(id),
        (layer) => this.jpeg.lookup(layer),
      ),
      screen: new ScreenRenderer(this.gl, this.canvas),
      timer: new GpuTimer(this.gl),
    };
  }

  /**
   * Every image something holds (#73): the document and every undo or redo step, the
   * Files panel, the preview on screen (a drag or a stroke), the text being typed and a
   * stroke in progress. An image in the store that isn't here has leaked.
   */
  imageHolders(): Set<ImageId> {
    const ids = this.history.reachableImages();
    for (const f of this.files.list) ids.add(f.imageId);
    for (const id of referencedImages(this.displayDoc)) ids.add(id);
    for (const id of this.text.heldImages()) ids.add(id);
    const stroke = this.painter.strokeImage;
    if (stroke) ids.add(stroke);
    if (this.copied) for (const id of referencedImages({ ...EMPTY_DOC, layers: [this.copied.layer] })) ids.add(id);
    return ids;
  }

  /**
   * The leak check (#73): images nobody holds, and images a layer on screen uses that are
   * gone. Both empty when all is well. Used by the tests only.
   */
  checkImages(): { unreferenced: ImageId[]; missing: ImageId[] } {
    const unreferenced = this.images.unreferenced(this.imageHolders());
    const missing = [...referencedImages(this.displayDoc)].filter((id) => !this.images.has(id));
    return { unreferenced, missing };
  }

  /** Frees an image no layer or undo step uses (a text preview, for one). */
  releaseImage(id: ImageId): void {
    this.releaseImages([id]);
  }

  private releaseImages(ids: readonly ImageId[]): void {
    for (const id of ids) {
      // Files in the Files panel keep their pixels so they can be placed again.
      if (this.files.usesImage(id)) continue;
      // So does a layer Ctrl+C copied, until something else is copied (#119).
      if (this.copied && (this.copied.layer.imageId === id || this.copied.layer.maskId === id)) continue;
      this.gpu?.compositor.releaseImage(id);
      this.images.release(id);
      const thumb = this.imageThumbs.get(id);
      if (thumb) URL.revokeObjectURL(thumb);
      this.imageThumbs.delete(id);
    }
  }
}

function clampSettings(s: BrushSettings): BrushSettings {
  const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);
  return {
    size: Math.round(clamp(s.size, MIN_BRUSH_SIZE, MAX_BRUSH_SIZE)),
    hardness: clamp(s.hardness, 0, 1),
    opacity: clamp(s.opacity, 0.01, 1),
  };
}

/**
 * The one picture on the clipboard, as pixels, to check against a copied layer (#119). The
 * desktop app reads pixels; the browser build only gets an encoded file, decoded here.
 */
async function pictureOf(content: Awaited<ReturnType<typeof readClipboard>>, size: { width: number; height: number }): Promise<RgbaImage | null> {
  if (content.kind === "pixels") return content.image;
  if (content.kind !== "files" || content.files.length !== 1) return null;
  try {
    const bitmap = await createImageBitmap(content.files[0]!, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
    // Another size can't be the copied layer: skip reading its pixels back (a big one takes a while).
    if (bitmap.width !== size.width || bitmap.height !== size.height) {
      bitmap.close();
      return null;
    }
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } catch {
    return null; // Not an image we can read: pasted the usual way, which says why.
  }
}

/** Whether two plain values (documents) are equal, by identity first. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** A question for the user, with its buttons (M8). */
export interface Prompt {
  readonly title: string;
  readonly message: string;
  readonly buttons: readonly { readonly label: string; readonly value: string; readonly primary?: boolean }[];
}

/** How long the screen keeps a larger region after it could shrink (#115). */
export const REGION_HOLD_MS = 1000;

function contains(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
}

/** How much darker the picture outside what export takes is drawn: in the Crop tool, and in the others (#102). */
export const CROP_DIM = 0.6;
export const OUTSIDE_DIM = 0.35;

/** A view of a `rect.width` × `rect.height` area placed at `rect`, as a view of the canvas. */
function atRect(view: ViewState, rect: { readonly x: number; readonly y: number }): ViewState {
  return { ...view, offsetX: view.offsetX - rect.x * view.zoom, offsetY: view.offsetY - rect.y * view.zoom };
}
