/**
 * Text layers: their style, and how their text is laid out into lines.
 *
 * Pure: measuring text needs the DOM, so layout takes a `measure` function. The renderer
 * (src/render/text.ts) passes one backed by Canvas 2D; tests pass a fake.
 */
import type { Transform } from "./transform";

export const TEXT_ALIGNS = ["left", "center", "right"] as const;
export type TextAlign = (typeof TEXT_ALIGNS)[number];

export interface TextStyle {
  /** The font family the user picked, e.g. "Anton" or "Impact". */
  readonly font: string;
  /** Font size in canvas pixels. */
  readonly size: number;
  /** "#rrggbb" */
  readonly fill: string;
  /** "#rrggbb" */
  readonly outline: string;
  /** Outline width in canvas pixels; 0 for none. */
  readonly outlineWidth: number;
  readonly align: TextAlign;
}

/** The bundled meme font (SIL Open Font License), used when nothing else is chosen. */
export const DEFAULT_FONT = "Anton";

export const DEFAULT_TEXT_STYLE: TextStyle = Object.freeze({
  font: DEFAULT_FONT,
  size: 64,
  fill: "#ffffff",
  outline: "#000000",
  outlineWidth: 6,
  align: "center",
});

export const MIN_FONT_SIZE = 4;
export const MAX_FONT_SIZE = 1000;
export const MAX_OUTLINE_WIDTH = 60;

/**
 * The most pixels one text image may have (#79). With the side limit below, it keeps a
 * huge font or a tall wall of text from running the drawing out of memory: 32 M pixels is
 * 128 MB of RGBA, more than a 4K-wide caption needs.
 */
export const MAX_TEXT_PIXELS = 32 * 1024 * 1024;

/** True if a text image of this size can be drawn: no side over `maxSide`, and not too many pixels. */
export function textImageFits(width: number, height: number, maxSide: number): boolean {
  return width <= maxSide && height <= maxSide && width * height <= MAX_TEXT_PIXELS;
}

/**
 * The most characters a text layer holds (#76): plenty for a wall of text, but a long log
 * or file pasted by mistake is refused rather than drawn.
 */
export const MAX_TEXT_LENGTH = 3000;

/**
 * Whether pasting `pasted` in place of the selection `start`..`end` of `text` keeps it
 * within MAX_TEXT_LENGTH. Line breaks are counted as a text box stores them (one "\n").
 */
export function pasteFits(text: string, start: number, end: number, pasted: string): boolean {
  const added = pasted.replace(/\r\n?/g, "\n").length;
  return text.length - Math.abs(end - start) + added <= MAX_TEXT_LENGTH;
}

/** A character count as the status bar shows it: "3,000". */
export function formatCount(n: number): string {
  return n.toLocaleString("en-US");
}

/** Lines sit this far apart, as a multiple of the font size. Meme fonts are set tight. */
export const LINE_HEIGHT = 1.15;

export function clampFontSize(size: number): number {
  return Number.isFinite(size) ? Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(size))) : DEFAULT_TEXT_STYLE.size;
}

export function clampOutlineWidth(width: number): number {
  return Number.isFinite(width) ? Math.min(MAX_OUTLINE_WIDTH, Math.max(0, Math.round(width))) : DEFAULT_TEXT_STYLE.outlineWidth;
}

/** Width in canvas pixels of `text` drawn at `style`'s font and size. */
export type MeasureText = (text: string) => number;

export interface TextLine {
  readonly text: string;
  /** Left edge of the line's text, from the left edge of the layer. */
  readonly x: number;
  /** Baseline, from the top edge of the layer. */
  readonly baseline: number;
  readonly width: number;
}

export interface TextLayout {
  readonly lines: readonly TextLine[];
  /** Size of the layer: the text plus room for the outline on every side. */
  readonly width: number;
  readonly height: number;
  /** Room left of and right of the text, so the outline is never clipped. */
  readonly pad: number;
  /** Room above the first line and below the last, which can be more than `pad` for tall glyphs. */
  readonly padTop: number;
  readonly padBottom: number;
  /** Distance between baselines. */
  readonly lineHeight: number;
}

/**
 * The font's vertical metrics at the style's size, in canvas pixels. `ascent` and
 * `descent` are the font's own (what CSS centres in a line), `inkAscent` and `inkDescent`
 * how far its tallest glyphs actually reach.
 */
export interface FontMetrics {
  readonly ascent: number;
  readonly descent: number;
  readonly inkAscent: number;
  readonly inkDescent: number;
}

/** Typical meme-font metrics, for layouts measured without a font (tests). */
export function defaultMetrics(size: number): FontMetrics {
  return { ascent: size * 0.8, descent: size * 0.2, inkAscent: size * 0.8, inkDescent: size * 0.2 };
}

/**
 * Lays out `text` into lines. With `boxWidth`, lines wrap at spaces to fit it (a word too
 * long for the box is broken where it must be), and the layer is the box's width. With
 * `maxWidth` instead, lines wrap the same way but the layer is as wide as its widest line.
 * With neither, only line breaks in the text start new lines and the layer is as wide as
 * the widest line. Spaces at the end of a wrapped line don't count towards its width.
 *
 * Lines are placed as CSS places them (the font's ascent and descent centred in each
 * line), so a text box with the same font, line height and padding shows the same lines
 * in the same places: the on-canvas editor relies on that.
 */
export function layoutText(
  text: string,
  style: TextStyle,
  measure: MeasureText,
  boxWidth?: number,
  metrics: FontMetrics = defaultMetrics(style.size),
  maxWidth?: number,
): TextLayout {
  const pad = Math.ceil(style.outlineWidth / 2) + Math.ceil(style.size * 0.08);
  const wrapAt = boxWidth ?? maxWidth;
  const inner = wrapAt === undefined ? Infinity : Math.max(1, wrapAt - 2 * pad);
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) lines.push(...wrap(paragraph, inner, measure));

  const widths = lines.map((l) => measure(l.trimEnd()));
  const textWidth = boxWidth === undefined ? Math.max(0, ...widths) : inner;
  const width = Math.max(1, Math.ceil(textWidth + 2 * pad));
  const lineHeight = style.size * LINE_HEIGHT;
  // Baseline within a line, as CSS puts it: half the leading above the font's ascent.
  const baselineInLine = (lineHeight - (metrics.ascent + metrics.descent)) / 2 + metrics.ascent;
  // Glyphs that reach above the first line or below the last get more room.
  const padTop = pad + Math.ceil(Math.max(0, metrics.inkAscent - baselineInLine));
  const padBottom = pad + Math.ceil(Math.max(0, metrics.inkDescent - (lineHeight - baselineInLine)));
  const height = Math.max(1, Math.ceil(lines.length * lineHeight + padTop + padBottom));

  return {
    pad,
    padTop,
    padBottom,
    lineHeight,
    width,
    height,
    lines: lines.map((line, i) => {
      const w = widths[i]!;
      const x = style.align === "left" ? pad : style.align === "right" ? pad + textWidth - w : pad + (textWidth - w) / 2;
      return { text: line.trimEnd(), x, baseline: padTop + baselineInLine + i * lineHeight, width: w };
    }),
  };
}

/** Greedy word wrap of one paragraph (no "\n") into lines no wider than `max`. */
export function wrap(paragraph: string, max: number, measure: MeasureText): string[] {
  if (max === Infinity || measure(paragraph) <= max) return [paragraph];
  const lines: string[] = [];
  // Words keep the spaces after them, so wrapping never loses or adds characters.
  const words = paragraph.match(/\S+\s*|\s+/g) ?? [""];
  let line = "";
  for (const word of words) {
    if (line !== "" && measure((line + word).trimEnd()) > max) {
      lines.push(line);
      line = word;
    } else line += word;
    const visible = line.trimEnd();
    if (measure(visible) > max) {
      // A single word wider than the box: break it into pieces that fit.
      const pieces = breakWord(visible, max, measure);
      lines.push(...pieces.slice(0, -1));
      line = pieces.at(-1)! + line.slice(visible.length);
    }
  }
  lines.push(line);
  return lines;
}

function breakWord(word: string, max: number, measure: MeasureText): string[] {
  const pieces: string[] = [];
  let piece = "";
  for (const ch of word) {
    if (piece !== "" && measure(piece + ch) > max) {
      pieces.push(piece);
      piece = ch;
    } else piece += ch;
  }
  pieces.push(piece);
  return pieces;
}

/** "#rrggbb" for a valid colour string, or the fallback. */
export function normalizeHex(value: string, fallback: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(value.trim());
  return m ? `#${m[1]!.toLowerCase()}` : fallback;
}

/**
 * Where a text layer's centre goes when its size changes from `from` to `to`, so that the
 * edge it is anchored to stays put: the top or bottom edge, and the side its lines are
 * aligned to (the middle for centred text). Works for rotated and flipped layers.
 */
export function anchoredTransform(
  t: Transform,
  from: { width: number; height: number },
  to: { width: number; height: number },
  align: TextAlign,
  anchor: "top" | "bottom",
): Transform {
  const side = align === "left" ? -0.5 : align === "right" ? 0.5 : 0;
  const end = anchor === "top" ? -0.5 : 0.5;
  // The anchor point's offset from the centre, in layer pixels, before and after.
  const dx = side * (from.width - to.width);
  const dy = end * (from.height - to.height);
  const cos = Math.cos(t.rotation);
  const sin = Math.sin(t.rotation);
  const lx = dx * t.scaleX;
  const ly = dy * t.scaleY;
  return { ...t, x: t.x + cos * lx - sin * ly, y: t.y + sin * lx + cos * ly };
}

/**
 * A transform with `t`'s scale and rotation that puts the point at fractions (fx, fy) of
 * a `width` × `height` layer at document point `at`. For keeping a corner or edge of a
 * resized layer where it was.
 */
export function placePoint(
  t: Transform,
  width: number,
  height: number,
  fx: number,
  fy: number,
  at: readonly [number, number],
): Transform {
  const lx = (fx - 0.5) * width * t.scaleX;
  const ly = (fy - 0.5) * height * t.scaleY;
  const cos = Math.cos(t.rotation);
  const sin = Math.sin(t.rotation);
  return { ...t, x: at[0] - (cos * lx - sin * ly), y: at[1] - (sin * lx + cos * ly) };
}

const NAME_LENGTH = 32;

/**
 * `t` moved sideways, as little as possible, so a `width`-wide unrotated layer lies within
 * `margin` of the canvas's left and right edges (or is centred, if it's wider than that).
 * Rotated layers are returned as they are.
 */
export function keepInsideX(t: Transform, width: number, docWidth: number, margin: number): Transform {
  if (t.rotation !== 0) return t;
  const half = (width * Math.abs(t.scaleX)) / 2;
  const lo = margin + half;
  const hi = docWidth - margin - half;
  const x = lo > hi ? docWidth / 2 : Math.min(hi, Math.max(lo, t.x));
  return x === t.x ? t : { ...t, x };
}

/** How far text placed with a click stays from the canvas's sides, like captions. */
export function textMargin(docWidth: number, docHeight: number): number {
  return captionPreset(docWidth, docHeight).margin;
}

/** A text layer's automatic name: its first line, shortened. */
export function textLayerName(text: string): string {
  const first = text.trim().split("\n")[0]!.trim();
  if (!first) return "Text";
  return first.length > NAME_LENGTH ? `${first.slice(0, NAME_LENGTH - 1).trimEnd()}…` : first;
}

/**
 * The style and box for top and bottom captions on a `docWidth` × `docHeight` canvas:
 * white Anton with a black outline, centred, in a box the canvas's width minus a margin.
 */
export function captionPreset(docWidth: number, docHeight: number): { style: TextStyle; boxWidth: number; margin: number } {
  const margin = Math.max(4, Math.round(Math.min(docWidth, docHeight) * 0.03));
  const size = clampFontSize(Math.min(docWidth / 9, docHeight / 6));
  return {
    margin,
    boxWidth: Math.max(1, docWidth - 2 * margin),
    style: {
      ...DEFAULT_TEXT_STYLE,
      font: DEFAULT_FONT,
      size,
      align: "center",
      outlineWidth: clampOutlineWidth(Math.max(2, size * 0.1)),
    },
  };
}

/** A style with every value in range, from the user or from a project file (M8). */
export function sanitizeTextStyle(style: TextStyle): TextStyle {
  return {
    font: (typeof style.font === "string" ? style.font.trim() : "") || DEFAULT_TEXT_STYLE.font,
    size: clampFontSize(style.size),
    fill: normalizeHex(typeof style.fill === "string" ? style.fill : "", DEFAULT_TEXT_STYLE.fill),
    outline: normalizeHex(typeof style.outline === "string" ? style.outline : "", DEFAULT_TEXT_STYLE.outline),
    outlineWidth: clampOutlineWidth(style.outlineWidth),
    align: TEXT_ALIGNS.includes(style.align) ? style.align : DEFAULT_TEXT_STYLE.align,
  };
}
