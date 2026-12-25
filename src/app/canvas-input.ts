/**
 * Pointer, wheel and drop handling for the canvas area: zoom toward the cursor, pan with
 * Space-drag or middle-drag, route other drags to the active tool, and accept files.
 */
import { onNativeFileDrop } from "../platform/drop";
import { isImageName } from "./import";
import { isProjectName } from "./project-file";
import { panBy, pinchFactor, screenToDoc, WHEEL_GESTURE_MS, wheelFactor, wheelSource, type WheelSource } from "../render/view";
import { MoveTool, type HandleId } from "../tools/move-tool";
import { CropTool } from "../tools/crop-tool";
import type { CropHandle } from "../model/crop";
import type { Editor, ToolId } from "./editor";
import { findLayer, isTextLayer } from "../model/document";

const BRUSH_TOOLS: ReadonlySet<ToolId> = new Set(["brush", "eraser", "eyedropper"]);


export interface CanvasInput {
  readonly moveTool: MoveTool;
  readonly cropTool: CropTool;
  dispose(): void;
}

const NON_TEXT_INPUTS = new Set(["range", "checkbox", "radio", "button", "color", "file", "submit", "reset"]);

/** True while the user is typing text, when every shortcut must stay out of the way. */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable || el.tagName === "TEXTAREA") return true;
  return el.tagName === "INPUT" && !NON_TEXT_INPUTS.has((el as HTMLInputElement).type);
}

// Keys a focused slider, checkbox or dropdown uses itself. Delete and Backspace too, so a
// stray press never deletes the layer.
const CONTROL_KEYS = new Set([" ", "Enter", "Home", "End", "PageUp", "PageDown", "Delete", "Backspace"]);
// A slider does nothing with Space or Enter: let them pan and close Scissors shapes.
const SLIDER_FREE_KEYS = new Set([" ", "Enter"]);
const FOCUSABLE = "input, select, textarea, button, label, a[href], [tabindex], [contenteditable]";

/**
 * A press on something that can't take focus (the canvas, a layer row, a panel's
 * background) takes focus away from the control that has it, as browsers usually do. Some
 * web views keep it, and the control would then keep swallowing keys such as Delete.
 */
export function releaseFocus(target: EventTarget | null): void {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || focused === document.body) return;
  if (target instanceof Node && focused.contains(target)) return;
  if (target instanceof Element && target.closest(FOCUSABLE)) return;
  focused.blur();
}

/**
 * True when the focused control uses this plain key itself: arrows, Space and the like on a
 * slider or dropdown, Space and Enter on a button. Letters and [ ] are never the control's,
 * so tool keys and brush size keep working after a slider is dragged (it keeps focus). Ctrl
 * shortcuts such as undo work everywhere.
 */
export function usesPlainKey(target: EventTarget | null, key: string): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  if (el.tagName === "BUTTON") return key === " " || key === "Enter";
  if (el.tagName !== "INPUT" && el.tagName !== "SELECT") return false;
  if ((el as HTMLInputElement).type === "range" && SLIDER_FREE_KEYS.has(key)) return false;
  return key.startsWith("Arrow") || CONTROL_KEYS.has(key);
}

export function attachCanvasInput(
  editor: Editor,
  area: HTMLElement,
  onDragFiles: (active: boolean) => void,
): CanvasInput {
  const moveTool = new MoveTool(editor);
  const cropTool = new CropTool(editor);
  let spaceHeld = false;
  let pan: { pointerId: number; x: number; y: number } | null = null;
  let toolPointer: number | null = null;

  const local = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = editor.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const docPoint = (e: { clientX: number; clientY: number }) => screenToDoc(editor.view, ...local(e));
  const docPointOf = (e: { clientX: number; clientY: number }) => {
    const [x, y] = docPoint(e);
    return { x, y };
  };
  const setCursor = () => {
    area.classList.toggle("pan-ready", spaceHeld && !pan);
    area.classList.toggle("panning", !!pan);
  };

  // A touchpad's two-finger scroll pans; a pinch (Ctrl+wheel from the browser) and a
  // mouse wheel zoom toward the cursor (#48). One gesture keeps the source it started as,
  // so a fast flick's big steps don't turn a pan into a zoom.
  let gesture: { source: WheelSource; time: number } | null = null;
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (editor.doc.width === 0) return;
    const now = e.timeStamp;
    const source = gesture && now - gesture.time < WHEEL_GESTURE_MS ? gesture.source : wheelSource(e);
    gesture = { source, time: now };
    const [x, y] = local(e);
    if (e.ctrlKey || e.metaKey) {
      editor.zoomBy(source === "touchpad" ? pinchFactor(e.deltaY) : wheelFactor(e.deltaY, e.deltaMode), x, y);
    } else if (source === "touchpad") {
      editor.setView(panBy(editor.view, -e.deltaX, -e.deltaY));
    } else {
      editor.zoomBy(wheelFactor(e.deltaY, e.deltaMode), x, y);
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    if (pan || toolPointer !== null) return;
    if (e.button === 1 || (e.button === 0 && spaceHeld)) {
      e.preventDefault();
      pan = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
      area.setPointerCapture(e.pointerId);
      setCursor();
      return;
    }
    if (e.button !== 0) return;
    if (editor.tool === "text") {
      // Clicks in the text box itself place the caret as usual.
      if ((e.target as Element).closest("[data-text-editor]")) return;
      // A click outside the text being edited ends editing, and does nothing else.
      if (editor.text.editing) return editor.text.end();
      const [x, y] = docPoint(e);
      const hit = editor.hitTest(x, y);
      if (hit && isTextLayer(findLayer(editor.doc, hit))) editor.text.edit(hit);
      else editor.text.startAt(x, y);
      // Keep the click from taking focus away from the new text box.
      e.preventDefault();
      return;
    }
    if (editor.tool === "scissors") {
      toolPointer = e.pointerId;
      area.setPointerCapture(e.pointerId);
      editor.scissors.pointerDown(local(e), { shift: e.shiftKey, alt: e.altKey });
      return;
    }
    if (BRUSH_TOOLS.has(editor.tool)) {
      if (editor.brush.pointerDown(docPointOf(e), local(e), { alt: e.altKey })) {
        toolPointer = e.pointerId;
        area.setPointerCapture(e.pointerId);
      }
      // Alt would focus the window menu on release; it means "pick" or "restore" here.
      if (e.altKey) e.preventDefault();
      return;
    }
    if (editor.tool === "crop") {
      if (editor.doc.width === 0) return;
      const cropHandle = (e.target as Element).closest<HTMLElement | SVGElement>("[data-crop-handle]")?.dataset.cropHandle as
        | CropHandle
        | undefined;
      toolPointer = e.pointerId;
      area.setPointerCapture(e.pointerId);
      cropTool.pointerDown(docPoint(e), cropHandle ?? null);
      return;
    }
    if (editor.tool !== "move") return;
    const handle = (e.target as Element).closest<HTMLElement | SVGElement>("[data-handle]")?.dataset.handle as
      | HandleId
      | undefined;
    toolPointer = e.pointerId;
    area.setPointerCapture(e.pointerId);
    moveTool.pointerDown(docPoint(e), handle ?? null);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (pan && e.pointerId === pan.pointerId) {
      editor.setView(panBy(editor.view, e.clientX - pan.x, e.clientY - pan.y));
      pan.x = e.clientX;
      pan.y = e.clientY;
    } else if (BRUSH_TOOLS.has(editor.tool)) {
      // Hover too, for the brush outline. Coalesced events keep fast strokes smooth.
      if (toolPointer !== null && e.pointerId !== toolPointer) return;
      const events = toolPointer !== null && e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      editor.brush.pointerMove((events.length ? events : [e]).map(docPointOf), local(e));
    } else if (editor.tool === "scissors") {
      // Hover too, for the rubber-band line to the cursor.
      if (toolPointer === null || e.pointerId === toolPointer) editor.scissors.pointerMove(local(e));
    } else if (e.pointerId === toolPointer) {
      if (editor.tool === "crop") cropTool.pointerMove(docPoint(e), e.shiftKey);
      else moveTool.pointerMove(docPoint(e), e.shiftKey);
    }
  };
  // Double-clicking a text layer with the Move tool edits its text.
  const onDoubleClick = (e: MouseEvent) => {
    if (editor.tool !== "move" || e.button !== 0) return;
    const [x, y] = docPoint(e);
    const hit = editor.hitTest(x, y);
    if (hit && isTextLayer(findLayer(editor.doc, hit))) {
      e.preventDefault();
      editor.text.edit(hit);
    }
  };
  const onPointerLeave = () => {
    if (editor.tool === "scissors" && toolPointer === null) editor.scissors.pointerMove(null);
    if (BRUSH_TOOLS.has(editor.tool) && toolPointer === null) editor.brush.pointerMove([], null);
  };

  const onPointerUp = (e: PointerEvent) => {
    if (pan && e.pointerId === pan.pointerId) {
      pan = null;
      setCursor();
    } else if (e.pointerId === toolPointer) {
      toolPointer = null;
      if (editor.tool === "scissors") editor.scissors.pointerUp();
      else if (BRUSH_TOOLS.has(editor.tool)) editor.brush.pointerUp();
      else if (editor.tool === "crop") cropTool.pointerUp();
      else moveTool.pointerUp();
    }
  };

  // Capture can be lost without a pointerup (alt-tab, a system dialog). End the gesture.
  const onLostCapture = (e: PointerEvent) => {
    if (pan && e.pointerId === pan.pointerId) {
      pan = null;
      setCursor();
    } else if (e.pointerId === toolPointer) {
      toolPointer = null;
      // A freehand stroke keeps what was drawn; a point drag is dropped.
      if (editor.tool === "scissors") editor.scissors.lostPointer();
      // A stroke keeps what was painted.
      else if (BRUSH_TOOLS.has(editor.tool)) editor.brush.pointerUp();
      else if (editor.tool === "crop") cropTool.cancel();
      else moveTool.cancel();
    }
  };

  // The button last focused by a mouse click. It keeps focus, but Space should still pan.
  let clickedButton: EventTarget | null = null;
  const onWindowPointerDown = (e: PointerEvent) => {
    clickedButton = e.target instanceof Element ? e.target.closest("button") : null;
    releaseFocus(e.target);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Tab") clickedButton = null;
    if (isTyping(e.target)) return;
    if (e.code === "Space") {
      // A dropdown, or a button reached with the keyboard, uses Space itself. A button that
      // was just clicked with the mouse still has focus but should not block panning.
      if (usesPlainKey(e.target, " ") && e.target !== clickedButton) return;
      e.preventDefault();
      if (!spaceHeld) {
        spaceHeld = true;
        setCursor();
      }
    } else if (e.key === "Escape" && cropTool.dragging) {
      toolPointer = null;
      cropTool.cancel();
    } else if (e.key === "Escape" && moveTool.dragging) {
      toolPointer = null;
      moveTool.cancel();
    } else if (e.key === "Escape" && editor.brush.stroking) {
      toolPointer = null;
      editor.brush.cancel();
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.code === "Space") {
      spaceHeld = false;
      setCursor();
    }
  };
  const onBlur = () => {
    spaceHeld = false;
    setCursor();
  };

  // Files from Explorer, placed at the drop point. (Files panel entries are dragged with
  // pointer events instead, see src/ui/FilesPanel.tsx.)
  let depth = 0;
  const accepts = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
  const onDragEnter = (e: DragEvent) => {
    if (!accepts(e)) return;
    e.preventDefault();
    depth += 1;
    onDragFiles(true);
  };
  const onDragOver = (e: DragEvent) => {
    if (!accepts(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  };
  const onDragLeave = (e: DragEvent) => {
    if (!accepts(e)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) onDragFiles(false);
  };
  /** Into an empty canvas the first file becomes the canvas and the rest are centred on it. */
  const dropPoint = (e: { clientX: number; clientY: number }) => {
    const [x, y] = docPoint(e);
    return editor.doc.width > 0 ? { x, y } : undefined;
  };
  const onDrop = (e: DragEvent) => {
    if (!accepts(e)) return;
    e.preventDefault();
    e.stopPropagation();
    depth = 0;
    onDragFiles(false);
    void editor.import(Array.from(e.dataTransfer?.files ?? []), { at: dropPoint(e) });
  };

  // Every drop that reaches the window is handled here, whatever it carries, so the webview
  // never opens it itself and replaces the app. That happens with a link dragged from a
  // browser, and on Linux with every file manager drop (WebKitGTK reports those as a bare
  // link list, not as files). Files among it go to the Files panel.
  const onWindowDragOver = (e: DragEvent) => e.preventDefault();
  const onWindowDrop = (e: DragEvent) => {
    // Text dragged into a text field (the layer rename box) is still inserted as usual.
    if (isTyping(e.target) && !e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    void editor.import(Array.from(e.dataTransfer?.files ?? []));
  };

  // Linux: desktop drops arrive natively instead (see src/platform/drop.ts).
  const inArea = (x: number, y: number) => {
    const r = area.getBoundingClientRect();
    return x >= r.left && x < r.right && y >= r.top && y < r.bottom;
  };
  const stopNativeDrop = onNativeFileDrop({
    wants: (name) => isImageName(name) || isProjectName(name),
    over: (x, y) => onDragFiles(inArea(x, y)),
    leave: () => onDragFiles(false),
    drop: (files, x, y) => {
      onDragFiles(false);
      if (inArea(x, y)) void editor.import(files, { at: dropPoint({ clientX: x, clientY: y }) });
      // Onto the Layers panel: placed as a layer, centred, as when dropped on Windows.
      else if (document.elementFromPoint(x, y)?.closest('[data-testid="layers-panel"]')) void editor.import(files, {});
      else void editor.import(files);
    },
  });

  area.addEventListener("wheel", onWheel, { passive: false });
  area.addEventListener("pointerdown", onPointerDown);
  area.addEventListener("pointermove", onPointerMove);
  area.addEventListener("pointerup", onPointerUp);
  area.addEventListener("pointercancel", onPointerUp);
  area.addEventListener("lostpointercapture", onLostCapture);
  area.addEventListener("pointerleave", onPointerLeave);
  area.addEventListener("dblclick", onDoubleClick);
  area.addEventListener("dragenter", onDragEnter);
  area.addEventListener("dragover", onDragOver);
  area.addEventListener("dragleave", onDragLeave);
  area.addEventListener("drop", onDrop);
  // Stop the middle button's auto-scroll.
  area.addEventListener("mousedown", (e) => e.button === 1 && e.preventDefault());
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
  // Files dropped anywhere else (tool bar, status bar) go to the Files panel. Without this
  // the webview would open the file itself and replace the app.
  window.addEventListener("pointerdown", onWindowPointerDown, true);
  window.addEventListener("dragover", onWindowDragOver);
  window.addEventListener("drop", onWindowDrop);

  return {
    moveTool,
    cropTool,
    dispose() {
      area.removeEventListener("wheel", onWheel);
      area.removeEventListener("pointerdown", onPointerDown);
      area.removeEventListener("pointermove", onPointerMove);
      area.removeEventListener("pointerup", onPointerUp);
      area.removeEventListener("pointercancel", onPointerUp);
      area.removeEventListener("lostpointercapture", onLostCapture);
      area.removeEventListener("pointerleave", onPointerLeave);
      area.removeEventListener("dblclick", onDoubleClick);
      area.removeEventListener("dragenter", onDragEnter);
      area.removeEventListener("dragover", onDragOver);
      area.removeEventListener("dragleave", onDragLeave);
      area.removeEventListener("drop", onDrop);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("pointerdown", onWindowPointerDown, true);
      window.removeEventListener("dragover", onWindowDragOver);
      window.removeEventListener("drop", onWindowDrop);
      stopNativeDrop();
    },
  };
}
