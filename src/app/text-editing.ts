/**
 * Creating and editing text layers.
 *
 * A text layer is drawn into an image (src/render/text.ts) each time its text or style
 * changes. While the user types, each version is shown as a preview; ending the edit
 * commits one command, so a whole edit is one undo step. An edit draws every version into
 * the same preview image (#73), which the command then takes over: one new image per
 * edit, not one per keystroke. Changes made with the tool
 * options or the Move tool's handles work the same way: previewed while dragging, one
 * command on release.
 */
import { addTextLayerCommand, editTextCommand } from "../commands/text-commands";
import { removeLayerCommand } from "../commands/layer-commands";
import {
  findLayer,
  insertLayer,
  isEmpty,
  isTextLayer,
  layerIndex,
  updateTextLayer,
  type ImageId,
  type LayerId,
  type TextLayer,
  type TextPatch,
} from "../model/document";
import {
  anchoredTransform,
  captionPreset,
  DEFAULT_TEXT_STYLE,
  formatCount,
  keepInsideX,
  MAX_TEXT_LENGTH,
  textLayerName,
  textImageFits,
  sanitizeTextStyle,
  textMargin,
  type TextLayout,
  type TextStyle,
} from "../model/text";
import type { Transform } from "../model/transform";
import { measureLayout, renderLayout } from "../render/text";
import type { Editor } from "./editor";
import { Fonts } from "./fonts";
import { newId } from "./images";

/** "Loading font…" shows only if loading takes longer than this. */
export const FONT_LOADING_DELAY_MS = 150;

/**
 * What a text change sets: the text, the style, the box (null removes the box) and the
 * width plain text wraps at.
 */
export interface TextChange {
  text?: string;
  style?: Partial<TextStyle>;
  boxWidth?: number | null;
  maxWidth?: number;
}

/** Where a re-rendered layer goes, given its new size. Defaults to keeping its anchor edge put. */
export type Placement = (width: number, height: number) => Transform;

interface Session {
  readonly layerId: LayerId;
  /** The layer before editing; undefined for a new one. */
  readonly original: TextLayer | undefined;
  /** Where a new layer goes in the stack. */
  readonly index: number;
  /** The layer as it is now, shown as a preview. */
  layer: TextLayer;
  layout: TextLayout;
}

export class TextEditing {
  readonly fonts = new Fonts();
  private _session: Session | null = null;
  /**
   * Images rendered for previews that no command has taken yet. Only these are redrawn in
   * place; an image a command holds is never changed.
   */
  private readonly previews = new Set<ImageId>();
  /** The images of edits that ended but wait for their font before committing (see end()). */
  private readonly waiting = new Set<ImageId>();
  /** The style the next new text gets: the last one used. */
  private _style: TextStyle = DEFAULT_TEXT_STYLE;
  /** The layer whose preview (tool options, Move handles) is showing, outside a session. */
  private pending: { id: LayerId; layer: TextLayer } | null = null;
  private loadingTimer = 0;
  /** Bumped on every font load, so only the latest one reports. */
  private loadToken = 0;
  /** Counts font picks waiting for their font, so only the latest one is applied. */
  private fontPick = 0;
  /** The missing font last reported in the status bar. */
  private reported = "";

  constructor(private readonly editor: Editor) {
    this.fonts.subscribe(() => editor.toolChanged());
  }

  /**
   * Images text editing holds right now (#73): the text being typed and a change waiting
   * to be committed. Not every preview it made: one it forgot to free is a leak.
   */
  heldImages(): ImageId[] {
    return [this._session?.layer.imageId, this.pending?.layer.imageId, ...this.waiting].filter((id): id is ImageId => !!id);
  }

  /** The text being edited on the canvas, if any. */
  get session(): { readonly layer: TextLayer; readonly layout: TextLayout } | null {
    return this._session;
  }

  get editing(): boolean {
    return this._session !== null;
  }

  /** The style the tool options show: the edited or selected text layer's, else the next new text's. */
  get style(): TextStyle {
    return this.target()?.style ?? this._style;
  }

  /** The text layer the tool options change. */
  private target(): TextLayer | undefined {
    if (this._session) return this._session.layer;
    const layer = this.editor.selectedLayer;
    return isTextLayer(layer) ? layer : undefined;
  }

  // ---- sessions ----------------------------------------------------------------------

  /**
   * Starts a new text layer at a document point (its top edge's middle, for centred text).
   * Its lines wrap at the canvas width (less a margin), and the layer stays as narrow as
   * its text (#74).
   */
  startAt(x: number, y: number): boolean {
    if (!this.canStart()) return false;
    const style = this._style;
    const { width, height } = this.editor.doc;
    const maxWidth = Math.max(1, width - 2 * textMargin(width, height));
    const rendered = this.attempt(() => this.render("", style, undefined, maxWidth));
    if (!rendered) return false;
    const fx = style.align === "left" ? 0 : style.align === "right" ? 1 : 0.5;
    const transform: Transform = {
      x: x + (0.5 - fx) * rendered.layout.width,
      y: y + rendered.layout.height / 2,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
    };
    this.startNew({ style, transform, anchor: "top", maxWidth }, rendered);
    return true;
  }

  /** Top text or Bottom text: a caption the width of the canvas, editing straight away. */
  startCaption(where: "top" | "bottom"): boolean {
    if (!this.canStart()) return false;
    const { width, height } = this.editor.doc;
    const { style, boxWidth, margin } = captionPreset(width, height);
    const rendered = this.attempt(() => this.render("", style, boxWidth));
    if (!rendered) return false;
    const h = rendered.layout.height;
    const y = where === "top" ? margin + h / 2 : height - margin - h / 2;
    const transform: Transform = { x: width / 2, y, scaleX: 1, scaleY: 1, rotation: 0 };
    this.startNew({ style, transform, anchor: where, boxWidth }, rendered);
    return true;
  }

  private canStart(): boolean {
    this.end();
    if (isEmpty(this.editor.doc)) {
      this.editor.setMessage("Open an image first");
      return false;
    }
    return true;
  }

  private startNew(
    base: { style: TextStyle; transform: Transform; anchor: "top" | "bottom"; boxWidth?: number; maxWidth?: number },
    rendered: { layout: TextLayout; imageId: ImageId },
  ): void {
    const layer: TextLayer = {
      kind: "text",
      id: newId("layer"),
      name: "Text",
      visible: true,
      opacity: 1,
      blendMode: "normal",
      transform: base.transform,
      text: "",
      style: base.style,
      anchor: base.anchor,
      ...(base.boxWidth !== undefined ? { boxWidth: base.boxWidth } : {}),
      ...(base.maxWidth !== undefined ? { maxWidth: base.maxWidth } : {}),
      imageId: rendered.imageId,
      width: rendered.layout.width,
      height: rendered.layout.height,
    };
    const selected = this.editor.selectedId;
    const below = selected ? layerIndex(this.editor.doc, selected) : -1;
    // Just above the selected layer, else on top.
    const index = below >= 0 ? below + 1 : this.editor.doc.layers.length;
    this._session = { layerId: layer.id, original: undefined, index, layer, layout: rendered.layout };
    this.editor.setTool("text");
    this.showSession();
    this.ensureFont(layer.style.font, "");
  }

  /**
   * Adds a finished text layer in one step, once its font has loaded: centred on the
   * canvas unless `transform` places it. For tests and future presets.
   */
  async addLayer(spec: {
    text: string;
    style?: Partial<TextStyle>;
    boxWidth?: number;
    maxWidth?: number;
    anchor?: "top" | "bottom";
    transform?: Transform;
    name?: string;
  }): Promise<LayerId> {
    const style = sanitize({ ...DEFAULT_TEXT_STYLE, ...spec.style });
    await this.fonts.load(style.font, spec.text);
    const { layout, imageId } = this.render(spec.text, style, spec.boxWidth, spec.maxWidth);
    this.previews.delete(imageId);
    const { width, height } = this.editor.doc;
    const layer: TextLayer = {
      kind: "text",
      id: newId("layer"),
      name: spec.name ?? textLayerName(spec.text),
      visible: true,
      opacity: 1,
      blendMode: "normal",
      transform: spec.transform ?? { x: width / 2, y: height / 2, scaleX: 1, scaleY: 1, rotation: 0 },
      text: spec.text,
      style,
      anchor: spec.anchor ?? "top",
      ...(spec.boxWidth !== undefined ? { boxWidth: spec.boxWidth } : {}),
      ...(spec.maxWidth !== undefined ? { maxWidth: spec.maxWidth } : {}),
      imageId,
      width: layout.width,
      height: layout.height,
    };
    this.editor.commit(addTextLayerCommand(layer));
    return layer.id;
  }

  /**
   * A text layer read from a project file (M8), drawn from its words and style once its font
   * has loaded (a missing font uses the fallback, as when editing). Not committed: the
   * caller puts it in the document. Text too large for this GPU keeps its words, drawn empty.
   */
  async restore(layer: TextLayer): Promise<TextLayer> {
    await this.fonts.load(layer.style.font, layer.text);
    try {
      const { layout, imageId } = this.render(layer.text, layer.style, layer.boxWidth, layer.maxWidth);
      this.previews.delete(imageId);
      return { ...layer, imageId, width: layout.width, height: layout.height };
    } catch (err) {
      if (!(err instanceof TextTooLarge)) throw err;
      const imageId = this.editor.images.add({ width: 1, height: 1, data: new Uint8Array(4) });
      return { ...layer, imageId };
    }
  }

  /** Edits an existing text layer on the canvas. */
  edit(id: LayerId): boolean {
    const layer = findLayer(this.editor.doc, id);
    if (!isTextLayer(layer)) return false;
    if (this._session?.layerId === id) return true;
    this.end();
    this.cancelPending();
    if (!layer.visible) {
      this.editor.setMessage("The layer is hidden");
      return false;
    }
    const layout = this.layoutOf(layer);
    this._session = { layerId: id, original: layer, index: layerIndex(this.editor.doc, id), layer, layout };
    this.editor.setTool("text");
    this.showSession();
    this.ensureFont(layer.style.font, layer.text);
    return true;
  }

  /** The text box's content changed. */
  input(text: string): void {
    const s = this._session;
    if (!s || text === s.layer.text) return;
    // The text box stops at the limit itself; this keeps any other way in to it too.
    if (text.length > MAX_TEXT_LENGTH) return this.editor.setMessage(limitMessage());
    if (text.length === MAX_TEXT_LENGTH) this.editor.setMessage(limitMessage());
    this.update(s, { text });
    this.ensureFont(s.layer.style.font, text);
  }

  /** A paste into the text box was refused because it would go past the limit (#76). */
  refusePaste(pastedLength: number): void {
    this.editor.setMessage(`Not pasted: that text is ${formatCount(pastedLength)} characters. ${limitMessage()}`);
  }

  /**
   * Ends editing: commits the edit as one undo step, or removes the layer if its text is
   * empty. Waits for the font first if glyphs are still loading.
   */
  end(): void {
    const s = this._session;
    if (!s) return;
    this._session = null;
    const { font } = s.layer.style;
    if (s.layer.text.trim() && !this.fonts.isReady(font, s.layer.text)) {
      // Rare: the last characters typed need a part of the font that is still loading. Its
      // image is kept meanwhile, even if another edit finishes first.
      const image = s.layer.imageId;
      if (this.previews.has(image)) this.waiting.add(image);
      void this.fonts.load(font, s.layer.text).then(() => {
        this.waiting.delete(image);
        this.finish(s, true);
      });
      this.editor.toolChanged();
      return;
    }
    this.finish(s, false);
  }

  private finish(s: Session, rerender: boolean): void {
    const editor = this.editor;
    let layer = s.layer;
    if (rerender) {
      // The document may have changed while the font loaded.
      if (s.original && findLayer(editor.doc, s.layerId) !== s.original) return this.dropPreview();
      // If it no longer fits, the last drawing (with the fallback glyphs) is kept.
      layer = this.attempt(() => this.rerendered(layer, {})) ?? layer;
    }
    const empty = !layer.text.trim();
    // Only a preview image may be freed here; an unchanged layer still shows its own.
    const drop = () => this.releasePreview(layer.imageId);
    if (!s.original) {
      if (empty) {
        drop();
        this.dropPreview();
        editor.cancelPreview();
        editor.select(null);
      } else {
        this.previews.delete(layer.imageId);
        editor.commit(addTextLayerCommand({ ...layer, name: textLayerName(layer.text) }, s.index));
        editor.select(layer.id);
      }
    } else if (empty) {
      drop();
      editor.commit(removeLayerCommand(s.layerId));
    } else if (!sameContent(layer, s.original)) {
      this.previews.delete(layer.imageId);
      editor.commit(editTextCommand(s.layerId, patchFrom(s.original, layer), "Edit text"));
    } else {
      // Nothing changed (or typed and typed back).
      drop();
      editor.cancelPreview();
    }
    this.dropPreview();
    editor.toolChanged();
  }

  /** The document changed under a session (an import landed, undo): show it again or stop. */
  documentChanged(): void {
    const s = this._session;
    if (s) {
      if (s.original && findLayer(this.editor.doc, s.layerId) !== s.original) {
        // The layer was changed or removed by something else: drop the edit.
        this._session = null;
        this.releasePreview(s.layer.imageId);
        this.dropPreview();
        this.editor.toolChanged();
      } else {
        this.showSession();
      }
    } else if (this.pending && findLayer(this.editor.doc, this.pending.id) === undefined) {
      this.cancelPending();
    }
  }

  // ---- changes outside a session -----------------------------------------------------

  /**
   * Changes the style of the edited or selected text layer, and of new text. `commit`
   * false previews (a slider being dragged); true makes it one undo step.
   */
  setStyle(patch: Partial<TextStyle>, commit: boolean): void {
    const style = sanitize({ ...this.style, ...patch });
    this._style = sanitize({ ...this._style, ...patch });
    if (patch.font !== undefined) this.reported = "";
    if (patch.font !== undefined) this.ensureFont(style.font, this.target()?.text ?? "");
    const s = this._session;
    if (s) {
      this.update(s, { style });
      return;
    }
    const layer = this.target();
    if (!layer) return this.editor.toolChanged();
    const pick = patch.font !== undefined ? ++this.fontPick : this.fontPick;
    if (patch.font !== undefined && !this.fonts.isReady(style.font, layer.text)) {
      // Draw it once the font is there, not in a fallback that would stay in the layer.
      // Only the latest pick lands, onto the layer as it is by then (other options may have
      // changed meanwhile).
      const id = layer.id;
      const font = style.font;
      void this.fonts.load(font, layer.text).then(() => {
        if (pick !== this.fontPick || this._session) return;
        const now = findLayer(this.editor.doc, id);
        if (isTextLayer(now)) this.change(id, { style: sanitize({ ...now.style, font }) }, undefined, commit, "Text style");
      });
      return;
    }
    this.change(layer.id, { style }, undefined, commit, "Text style");
  }

  /**
   * Re-renders a text layer with `change`, placed by `place` (by default keeping its anchor
   * edge where it was). With `commit` false it is only previewed. For the tool options and
   * the Move tool's handles.
   */
  change(id: LayerId, change: TextChange, place: Placement | undefined, commit: boolean, label: string): void {
    const editor = this.editor;
    const base = findLayer(editor.doc, id);
    if (!isTextLayer(base)) return;
    // A drag redraws into its own preview image each time (#73).
    if (this.pending && this.pending.id !== id) this.cancelPending();
    const into = this.pending?.layer.imageId;
    let layer = this.attempt(() => this.rerendered(base, change, place, into));
    if (!layer) {
      // Too large: a drag keeps its last preview that fit, and ending it commits that.
      if (!commit) return;
      if (!this.pending) return;
      layer = this.pending.layer;
    }
    if (!commit) {
      this.pending = { id, layer };
      editor.preview(updateTextLayer(editor.doc, id, patchFrom(base, layer)));
      return;
    }
    this.pending = null;
    if (sameContent(base, layer)) {
      this.release(layer.imageId);
      editor.cancelPreview();
      return;
    }
    this.previews.delete(layer.imageId);
    editor.commit(editTextCommand(id, patchFrom(base, layer), label));
  }

  /** Drops a preview made by change() without committing it. */
  cancelPending(): void {
    if (!this.pending) return;
    this.releasePreview(this.pending.layer.imageId);
    this.pending = null;
    this.editor.cancelPreview();
  }

  // ---- rendering ---------------------------------------------------------------------

  /** The layout of a layer as it is drawn now, for the on-canvas text box. */
  layoutOf(layer: TextLayer): TextLayout {
    return measureLayout(layer.text, layer.style, this.fonts.drawnAs(layer.style.font), layer.boxWidth, layer.maxWidth);
  }

  /** The family a layer's text is drawn in (its own, or the bundled font if that is missing). */
  drawnFont(style: TextStyle): string {
    return this.fonts.drawnAs(style.font);
  }

  /**
   * Draws text into an image: into `into` if that is a preview no command holds yet (the
   * edit's own image, #73), else into a new one. Throws TextTooLarge, drawing nothing, if
   * the image would be bigger than the GPU or the drawing can take (#79).
   */
  private render(
    text: string,
    style: TextStyle,
    boxWidth: number | undefined,
    maxWidth?: number,
    into?: ImageId,
  ): { layout: TextLayout; imageId: ImageId } {
    const family = this.fonts.drawnAs(style.font);
    const measured = measureLayout(text, style, family, boxWidth, maxWidth);
    if (!textImageFits(measured.width, measured.height, this.editor.maxTextureSide)) throw new TextTooLarge();
    let rendered: ReturnType<typeof renderLayout>;
    try {
      rendered = renderLayout(measured, style, family);
    } catch (e) {
      // The browser ran out of memory for the drawing (RangeError from getImageData).
      console.warn("Text could not be drawn", e);
      throw new TextTooLarge();
    }
    const { layout, image } = rendered;
    if (into !== undefined && this.previews.has(into)) {
      this.editor.images.replace(into, image);
      return { layout, imageId: into };
    }
    const imageId = this.editor.images.add(image);
    this.previews.add(imageId);
    return { layout, imageId };
  }

  /** `layer` with `change` drawn: into `into` if given (see render()), else into its own image if that is a preview. */
  private rerendered(layer: TextLayer, change: TextChange, place?: Placement, into?: ImageId): TextLayer {
    return this.rerenderedWithLayout(layer, change, place, into).layer;
  }

  private rerenderedWithLayout(
    layer: TextLayer,
    change: TextChange,
    place?: Placement,
    into: ImageId = layer.imageId,
  ): { layer: TextLayer; layout: TextLayout } {
    const text = change.text ?? layer.text;
    const style = change.style ? sanitize({ ...layer.style, ...change.style }) : layer.style;
    const boxWidth = change.boxWidth === null ? undefined : (change.boxWidth ?? layer.boxWidth);
    const maxWidth = change.maxWidth ?? layer.maxWidth;
    const { layout, imageId } = this.render(text, style, boxWidth, maxWidth, into);
    const transform = place
      ? place(layout.width, layout.height)
      : anchoredTransform(layer.transform, layer, layout, style.align, layer.anchor);
    const { boxWidth: _old, maxWidth: _oldMax, ...rest } = layer;
    void _old;
    void _oldMax;
    const next: TextLayer = {
      ...rest,
      ...(boxWidth !== undefined ? { boxWidth: Math.round(boxWidth) } : {}),
      ...(maxWidth !== undefined ? { maxWidth: Math.round(maxWidth) } : {}),
      text,
      style,
      transform,
      imageId,
      width: layout.width,
      height: layout.height,
    };
    return { layer: next, layout };
  }

  /** Runs a render; if the text is too large, says so and returns undefined. */
  private attempt<T>(draw: () => T): T | undefined {
    try {
      return draw();
    } catch (e) {
      if (!(e instanceof TextTooLarge)) throw e;
      this.editor.setMessage(tooLargeMessage());
      return undefined;
    }
  }

  private update(s: Session, change: TextChange): void {
    const before = s.layer;
    const old = before.imageId;
    const rendered = this.attempt(() => this.rerenderedWithLayout(before, change));
    // Too large: the text and its box stay as they were.
    if (!rendered) return this.showSession();
    let layer = rendered.layer;
    const layout = rendered.layout;
    // Text that wraps at the canvas width and just got wider stays on the canvas: it is
    // moved sideways rather than running off an edge, like a text box in a slide editor.
    // Text the user has already put past an edge is left where they put it.
    if (layer.maxWidth !== undefined && layer.boxWidth === undefined && layer.width > before.width) {
      const { width, height } = this.editor.doc;
      const margin = textMargin(width, height);
      const wasInside = keepInsideX(before.transform, before.width, width, margin) === before.transform;
      const transform = wasInside ? keepInsideX(layer.transform, layer.width, width, margin) : layer.transform;
      if (transform !== layer.transform) layer = { ...layer, transform };
    }
    s.layer = layer;
    s.layout = layout;
    // Drawn in place after the first change; only a different image is freed.
    if (old !== layer.imageId) this.releasePreview(old);
    this.showSession();
  }

  private showSession(): void {
    const s = this._session;
    if (!s) return;
    const doc = this.editor.doc;
    this.editor.preview(
      s.original ? updateTextLayer(doc, s.layerId, patchFrom(s.original, s.layer)) : insertLayer(doc, s.layer, Math.min(s.index, doc.layers.length)),
    );
    this.editor.select(s.layerId);
  }

  /**
   * Frees preview images no longer shown. The current session's, the pending change's and
   * those of edits waiting for their font are kept: an edit that finished late may end after
   * a new one began.
   */
  private dropPreview(): void {
    const keep = new Set([this._session?.layer.imageId, this.pending?.layer.imageId, ...this.waiting]);
    for (const id of [...this.previews]) if (!keep.has(id)) this.release(id);
  }

  private releasePreview(id: ImageId): void {
    if (!this.previews.delete(id)) return;
    this.release(id);
  }

  private release(id: ImageId): void {
    this.previews.delete(id);
    this.editor.releaseImage(id);
  }

  // ---- fonts -------------------------------------------------------------------------

  /**
   * Makes sure `family` is loaded with the glyphs `text` needs. Shows "Loading font…" if
   * that takes a while, says so if the font isn't installed, and redraws the text once the
   * font is there.
   */
  private ensureFont(family: string, text: string): void {
    if (this.fonts.isReady(family, text)) {
      if (this.fonts.state(family) === "missing") this.reportMissing(family);
      return;
    }
    const token = ++this.loadToken;
    window.clearTimeout(this.loadingTimer);
    this.loadingTimer = window.setTimeout(() => {
      if (token === this.loadToken) this.editor.setMessage("Loading font…");
    }, FONT_LOADING_DELAY_MS);
    void this.fonts.load(family, text).then((state) => {
      if (token !== this.loadToken) return;
      window.clearTimeout(this.loadingTimer);
      if (state === "missing") this.reportMissing(family);
      else if (this.editor.message === "Loading font…") this.editor.setMessage("");
      this.redraw(family);
    });
  }

  private reportMissing(family: string): void {
    // Once per family until it is picked again, not on every keystroke.
    if (this.reported === family) return;
    this.reported = family;
    this.editor.setMessage(missingFontMessage(family));
  }

  /** Redraws what is being edited or previewed in `family`, now that it has loaded. */
  private redraw(family: string): void {
    const s = this._session;
    if (s && s.layer.style.font === family) this.update(s, {});
    // Committed layers were drawn with the font ready (see end()), so they need nothing.
  }
}

export function missingFontMessage(family: string): string {
  return `${family} isn't installed, showing Anton`;
}

/** A text image would be too large to draw (#79). */
export class TextTooLarge extends Error {
  constructor() {
    super(tooLargeMessage());
    this.name = "TextTooLarge";
  }
}

export function tooLargeMessage(): string {
  return "That text would be too large to draw. Make the font smaller or the text shorter";
}

function limitMessage(): string {
  return `Text is limited to ${formatCount(MAX_TEXT_LENGTH)} characters`;
}

/** The fields of `after` that differ from `before`, for editTextCommand. */
function patchFrom(before: TextLayer, after: TextLayer): TextPatch {
  const patch: Record<string, unknown> = {};
  for (const key of ["text", "style", "boxWidth", "maxWidth", "imageId", "width", "height", "transform", "name"] as const) {
    if (before[key] !== after[key]) patch[key] = after[key];
  }
  // Renamed automatically while its name still follows its text.
  if (after.text !== before.text && before.name === textLayerName(before.text)) patch.name = textLayerName(after.text);
  if ("boxWidth" in before && !("boxWidth" in after)) patch.boxWidth = undefined;
  if ("maxWidth" in before && !("maxWidth" in after)) patch.maxWidth = undefined;
  return patch as TextPatch;
}

/** True when two versions of a text layer look the same and sit in the same place. */
function sameContent(a: TextLayer, b: TextLayer): boolean {
  const s = a.style;
  const t = b.style;
  const sameStyle =
    s.font === t.font && s.size === t.size && s.fill === t.fill && s.outline === t.outline && s.outlineWidth === t.outlineWidth && s.align === t.align;
  const p = a.transform;
  const q = b.transform;
  const samePlace = p.x === q.x && p.y === q.y && p.scaleX === q.scaleX && p.scaleY === q.scaleY && p.rotation === q.rotation;
  return a.text === b.text && a.boxWidth === b.boxWidth && a.maxWidth === b.maxWidth && sameStyle && samePlace;
}

function sanitize(style: TextStyle): TextStyle {
  return sanitizeTextStyle(style);
}
