/**
 * Draws a text layer's text into pixels with Canvas 2D. The result is an RgbaImage, which
 * the compositor treats like any image, so text gets the same adjustments, filters,
 * blending and export as everything else.
 */
import { DEFAULT_FONT, layoutText, type TextLayout, type TextStyle } from "../model/text";
import type { RgbaImage } from "./pixels";

export interface RenderedText {
  readonly layout: TextLayout;
  readonly image: RgbaImage;
}

/** A CSS font family name, quoted. */
export function quoteFamily(family: string): string {
  return `"${family.replace(/["\\]/g, "")}"`;
}

/** The CSS `font` for text in `family`, falling back to the bundled meme font. */
export function cssFont(family: string, size: number): string {
  const families = family === DEFAULT_FONT ? quoteFamily(DEFAULT_FONT) : `${quoteFamily(family)}, ${quoteFamily(DEFAULT_FONT)}`;
  return `${size}px ${families}, sans-serif`;
}

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function context(width: number, height: number): Context {
  if (typeof OffscreenCanvas !== "undefined") {
    const ctx = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
    if (ctx) return ctx;
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas 2D is not available");
  return ctx;
}

let measurer: Context | undefined;

/** Lays out text without drawing it: the size a text layer would have. */
export function measureLayout(text: string, style: TextStyle, family: string, boxWidth?: number): TextLayout {
  measurer ??= context(1, 1);
  const ctx = measurer;
  ctx.font = cssFont(family, style.size);
  return layoutText(text, style, (s) => ctx.measureText(s).width, boxWidth);
}

/**
 * Renders `text` in `style`, drawn in `family`: the font actually available, which is
 * `style.font` unless that is missing (see src/app/fonts.ts). The outline is a stroke
 * of `style.outlineWidth` centred on the glyph edges, drawn under the fill.
 */
export function renderText(text: string, style: TextStyle, family: string, boxWidth?: number): RenderedText {
  const layout = measureLayout(text, style, family, boxWidth);
  const ctx = context(layout.width, layout.height);
  ctx.font = cssFont(family, style.size);
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  if (style.outlineWidth > 0) {
    ctx.lineWidth = style.outlineWidth;
    ctx.strokeStyle = style.outline;
    for (const line of layout.lines) ctx.strokeText(line.text, line.x, line.baseline);
  }
  ctx.fillStyle = style.fill;
  for (const line of layout.lines) ctx.fillText(line.text, line.x, line.baseline);
  const data = ctx.getImageData(0, 0, layout.width, layout.height).data;
  return { layout, image: { width: layout.width, height: layout.height, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) } };
}
