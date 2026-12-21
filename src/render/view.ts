/**
 * How the document is placed on screen. Pure math, no DOM.
 * Screen coordinates are CSS pixels relative to the canvas element, y down.
 */

export interface ViewState {
  /** Document px → CSS px. */
  zoom: number;
  /** CSS px position of the document's top-left corner inside the canvas element. */
  offsetX: number;
  offsetY: number;
}

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 32;
/** Padding (CSS px) kept around the document when fitting it to the window. */
export const FIT_PADDING = 24;

export function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
}

/** Fits the document in the viewport. By default never enlarges past 100%. */
export function fitView(docW: number, docH: number, viewW: number, viewH: number, enlarge = false): ViewState {
  if (docW <= 0 || docH <= 0) return { zoom: 1, offsetX: 0, offsetY: 0 };
  let zoom = Math.min((viewW - 2 * FIT_PADDING) / docW, (viewH - 2 * FIT_PADDING) / docH);
  if (!enlarge) zoom = Math.min(1, zoom);
  zoom = clampZoom(zoom);
  return centered(docW, docH, viewW, viewH, zoom);
}

/** The document at `zoom`, centred in the viewport. */
export function centered(docW: number, docH: number, viewW: number, viewH: number, zoom: number): ViewState {
  return { zoom, offsetX: (viewW - docW * zoom) / 2, offsetY: (viewH - docH * zoom) / 2 };
}

/** Zooms by `factor`, keeping the document point under screen point (sx, sy) fixed. */
export function zoomAt(view: ViewState, factor: number, sx: number, sy: number): ViewState {
  const zoom = clampZoom(view.zoom * factor);
  const k = zoom / view.zoom;
  return { zoom, offsetX: sx - (sx - view.offsetX) * k, offsetY: sy - (sy - view.offsetY) * k };
}

export function panBy(view: ViewState, dx: number, dy: number): ViewState {
  return { ...view, offsetX: view.offsetX + dx, offsetY: view.offsetY + dy };
}

export function screenToDoc(view: ViewState, sx: number, sy: number): [number, number] {
  return [(sx - view.offsetX) / view.zoom, (sy - view.offsetY) / view.zoom];
}

export function docToScreen(view: ViewState, x: number, y: number): [number, number] {
  return [x * view.zoom + view.offsetX, y * view.zoom + view.offsetY];
}

/** What a wheel event comes from: a notched mouse wheel, or a touchpad's smooth scrolling (#48). */
export type WheelSource = "mouse" | "touchpad";

export interface WheelLike {
  readonly deltaX: number;
  readonly deltaY: number;
  readonly deltaMode: number;
}

/**
 * Guesses a wheel event's source; browsers don't say. A mouse wheel moves in whole notches
 * (100 px each in Chromium, about 40 in WebKitGTK, or lines), straight up or down. A touchpad sends small or
 * fractional steps, often sideways too. A free-spinning mouse wheel can look like a
 * touchpad: Ctrl+wheel always zooms, whatever the guess.
 */
export function wheelSource(e: WheelLike): WheelSource {
  if (e.deltaMode !== 0) return "mouse";
  if (e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 40) return "mouse";
  return "touchpad";
}

/** Events closer together than this belong to one gesture and keep its first guess. */
export const WHEEL_GESTURE_MS = 200;

/**
 * Zoom factor for a touchpad pinch, which arrives as a wheel event with Ctrl held and small
 * deltas: about 10% for a deltaY of 10, so a pinch follows the fingers.
 */
export function pinchFactor(deltaY: number): number {
  return Math.pow(1.01, -deltaY);
}

/** Zoom factor for a wheel event's deltaY (pixels). Smooth for trackpads, ~10% per mouse notch. */
export function wheelFactor(deltaY: number, deltaMode = 0): number {
  const px = deltaMode === 1 ? deltaY * 33 : deltaMode === 2 ? deltaY * 400 : deltaY;
  return Math.pow(1.0011, -px);
}
