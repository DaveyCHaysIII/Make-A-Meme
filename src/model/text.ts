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
  /** Room left around the text so the outline is never clipped. */
  readonly pad: number;
}

/**
 * Lays out `text` into lines. With `boxWidth`, lines wrap at spaces to fit it (a word too
 * long for the box is broken where it must be), and the layer is the box's width. Without
 * it, only line breaks in the text start new lines and the layer is as wide as the
 * widest line. Spaces at the end of a wrapped line don't count towards its width.
 */
export function layoutText(text: string, style: TextStyle, measure: MeasureText, boxWidth?: number): TextLayout {
  const pad = Math.ceil(style.outlineWidth / 2) + Math.ceil(style.size * 0.08);
  const inner = boxWidth === undefined ? Infinity : Math.max(1, boxWidth - 2 * pad);
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) lines.push(...wrap(paragraph, inner, measure));

  const widths = lines.map((l) => measure(l.trimEnd()));
  const textWidth = boxWidth === undefined ? Math.max(0, ...widths) : inner;
  const width = Math.max(1, Math.ceil(textWidth + 2 * pad));
  const lineHeight = style.size * LINE_HEIGHT;
  const height = Math.max(1, Math.ceil(lines.length * lineHeight + 2 * pad));
  // The baseline sits about 80% of the way down a line: the usual ascent of meme fonts.
  const firstBaseline = pad + (lineHeight - style.size) / 2 + style.size * 0.8;

  return {
    pad,
    width,
    height,
    lines: lines.map((line, i) => {
      const w = widths[i]!;
      const x = style.align === "left" ? pad : style.align === "right" ? pad + textWidth - w : pad + (textWidth - w) / 2;
      return { text: line.trimEnd(), x, baseline: firstBaseline + i * lineHeight, width: w };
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
