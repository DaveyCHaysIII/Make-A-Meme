/**
 * A new blank canvas (#85): its size, presets and background. Pure data; the editor makes
 * the pixels and the command (src/commands/canvas-commands.ts) puts them in the document.
 */

/** What the New canvas dialog starts with (owner's choice, 2026-12-21). */
export const DEFAULT_NEW_CANVAS = { width: 1920, height: 1080 } as const;

export interface CanvasPreset {
  readonly label: string;
  readonly width: number;
  readonly height: number;
}

/** The same ratios as the crop presets (SPEC). */
export const CANVAS_PRESETS: readonly CanvasPreset[] = [
  { label: "1:1", width: 1080, height: 1080 },
  { label: "16:9", width: 1920, height: 1080 },
  { label: "9:16", width: 1080, height: 1920 },
];

/** A colour as 0..255 RGB, or null for a transparent background. */
export type CanvasBackground = readonly [number, number, number] | null;

export interface NewCanvasSpec {
  readonly width: number;
  readonly height: number;
  readonly background: CanvasBackground;
}

/** A canvas side as a whole number of pixels from 1 to `max`; NaN gives `fallback`. */
export function clampCanvasSide(value: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return Math.min(fallback, max);
  return Math.min(max, Math.max(1, Math.round(value)));
}

/** The layer name for a blank canvas. */
export function canvasLayerName(background: CanvasBackground): string {
  return background ? "Background" : "Blank canvas";
}

/**
 * Straight-alpha RGBA pixels of `width` × `height`, all `background` (or all transparent).
 * Filled 32 bits at a time: a 1920 × 1080 canvas takes a few milliseconds.
 */
export function blankPixels(width: number, height: number, background: CanvasBackground): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  if (!background) return data;
  const [r, g, b] = background;
  const px = new Uint8Array([r, g, b, 255]);
  new Uint32Array(data.buffer).fill(new Uint32Array(px.buffer)[0]!);
  return data;
}
