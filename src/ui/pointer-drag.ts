/**
 * Drags inside the app (a Files panel entry onto the canvas, a layer row up or down) use
 * plain pointer events rather than HTML drag-and-drop. HTML drag-and-drop shares one
 * channel with drops from the desktop, and on Linux that channel belongs to Tauri's
 * native drop handling (see src/platform/drop.ts), which would swallow internal drags.
 */

/** Movement in CSS px before a press becomes a drag, so clicks and double-clicks still work. */
export const DRAG_THRESHOLD = 4;

export interface PointerDragHandlers {
  /** The press moved far enough to be a drag. */
  start?(x: number, y: number): void;
  /** The pointer moved during the drag (client coordinates). */
  move(x: number, y: number): void;
  /** Released after a drag. */
  end(x: number, y: number): void;
  /** Escape or a lost pointer ended the drag without a drop. */
  cancel(): void;
}

/** Follows a primary-button press until it is released; calls the handlers once it becomes a drag. */
export function trackPointerDrag(down: PointerEvent, h: PointerDragHandlers): void {
  if (down.button !== 0) return;
  const id = down.pointerId;
  let dragging = false;
  // Captured once the press becomes a drag (not before, so clicks and double-clicks on
  // children keep their targets), so the release reaches us even outside the window.
  const el = down.currentTarget instanceof Element ? down.currentTarget : null;

  const stop = () => {
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onCancel, true);
    window.removeEventListener("keydown", onKey, true);
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    // The button came up where we didn't see it (outside the window, before capture):
    // the drop was somewhere else, so drop nothing.
    if (e.buttons === 0) return onCancel(e);
    if (!dragging) {
      if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < DRAG_THRESHOLD) return;
      dragging = true;
      try {
        el?.setPointerCapture(id);
      } catch {
        // The pointer is already gone; the buttons check above still ends the drag.
      }
      h.start?.(e.clientX, e.clientY);
    }
    e.preventDefault(); // no text selection while dragging
    h.move(e.clientX, e.clientY);
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    stop();
    if (!dragging) return;
    swallowNextClick();
    h.end(e.clientX, e.clientY);
  };
  const onCancel = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    stop();
    if (dragging) h.cancel();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !dragging) return;
    e.preventDefault();
    e.stopPropagation();
    stop();
    h.cancel();
  };
  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", onCancel, true);
  window.addEventListener("keydown", onKey, true);
}

/**
 * A drag's release would also click the pressed element (it holds pointer capture), so
 * selecting a Files entry would undo the selection the drop just made. Swallow that click.
 */
function swallowNextClick(): void {
  const swallow = (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };
  // A click, if one comes, comes before the next press; if none came, stop waiting then.
  const stopWaiting = () => window.removeEventListener("click", swallow, true);
  window.addEventListener("click", swallow, { capture: true, once: true });
  window.addEventListener("pointerdown", stopWaiting, { capture: true, once: true });
}

/** The element under a client point that matches `selector`, if any. */
export function hitTest(x: number, y: number, selector: string): HTMLElement | null {
  return (document.elementFromPoint(x, y)?.closest(selector) as HTMLElement | null) ?? null;
}
