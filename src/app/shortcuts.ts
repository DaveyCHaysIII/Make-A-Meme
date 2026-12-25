/** Keyboard shortcuts. Ignored while typing in a text field. */
import { isTyping, usesPlainKey } from "./canvas-input";
import { TOOLS, type Editor } from "./editor";

export interface Shortcut {
  keys: string;
  action: string;
}

/** Listed on the shortcut sheet (src/ui/ShortcutSheet.tsx), with the tool keys from TOOLS. */
export const SHORTCUTS: readonly Shortcut[] = [
  { keys: "Ctrl+O", action: "Open images or a project (.meme)" },
  { keys: "Ctrl+N", action: "New blank canvas" },
  { keys: "Ctrl+V", action: "Paste an image as a layer" },
  { keys: "Ctrl+C", action: "Copy the selected layer (the meme if none is selected)" },
  { keys: "Ctrl+Shift+C", action: "Copy the finished meme" },
  { keys: "Ctrl+S", action: "Save as PNG or JPEG" },
  { keys: "Ctrl+Shift+S", action: "Save the project (.meme), to keep working on it later" },
  { keys: "Ctrl+Z", action: "Undo" },
  { keys: "Ctrl+Y / Ctrl+Shift+Z", action: "Redo" },
  { keys: "Ctrl+0", action: "Fit to window (also while typing)" },
  { keys: "Ctrl+1", action: "Actual size (100%, also while typing)" },
  { keys: "Ctrl+= / Ctrl+-", action: "Zoom in / out" },
  { keys: "Mouse wheel / Ctrl+wheel", action: "Zoom toward the cursor" },
  { keys: "Touchpad: two-finger scroll", action: "Pan" },
  { keys: "Touchpad: pinch", action: "Zoom toward the fingers" },
  { keys: "Space+drag / middle-drag", action: "Pan" },
  { keys: "Ctrl+J", action: "Duplicate layer" },
  { keys: "Delete", action: "Delete the selected layer or file" },
  { keys: "Ctrl+] / Ctrl+[", action: "Move layer up / down" },
  { keys: "Arrows (Shift: 10 px)", action: "Nudge layer" },
  { keys: "[ / ]", action: "Brush or eraser size down / up" },
  { keys: "Alt+click (Brush)", action: "Pick a colour from the canvas" },
  { keys: "Alt+drag (Eraser)", action: "Restore erased pixels" },
  { keys: "Tab", action: "Show / hide panels" },
  { keys: "Ctrl+Shift+F", action: "Show / hide frame timing (to check speed)" },
  { keys: "? / F1", action: "Show this list of shortcuts" },
];

export function attachShortcuts(editor: Editor, isDragging: () => boolean): () => void {
  // Alt changes what the Brush and Eraser do; the tool bar says so while it is held.
  // AltGr (typing @ or € on many layouts) reports Alt too: it isn't the Alt the tools use.
  const trackAlt = (e: KeyboardEvent | PointerEvent) => editor.setAltHeld(e.altKey && !e.getModifierState("AltGraph"));
  const altUp = (e: KeyboardEvent) => {
    if (e.key === "Alt") editor.setAltHeld(false);
    else trackAlt(e);
  };
  // Alt+Tab away never sends the keyup.
  const altReset = () => editor.setAltHeld(false);
  const onKeyDown = (e: KeyboardEvent) => {
    trackAlt(e);
    // The shortcut sheet is on top of everything: keys only close it.
    if (editor.shortcutsOpen) {
      if (e.key === "Escape" || e.key === "?" || e.key === "F1") {
        e.preventDefault();
        editor.showShortcuts(false);
      }
      return;
    }
    // A question on screen takes only Escape (Cancel), wherever focus is: after a file dialog
    // closes, focus can be back on the page rather than on the question's buttons.
    if (editor.prompt) {
      if (e.key === "Escape") {
        e.preventDefault();
        editor.answerPrompt("cancel");
      }
      return;
    }
    // The New canvas dialog handles its own keys.
    if (editor.newCanvasOpen) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (isTyping(e.target)) {
      // Fit and 100% change only the view, never the text, so they work while typing
      // too: a long text can push the canvas out of sight (#84).
      const digit = e.key === "0" || e.key === "1" ? e.key : e.code === "Digit0" ? "0" : e.code === "Digit1" ? "1" : "";
      if (ctrl && !e.altKey && !e.shiftKey && digit) {
        e.preventDefault();
        if (digit === "0") editor.fitToWindow();
        else editor.actualSize();
      }
      return;
    }
    // With a non-Latin layout (Russian, Greek…) e.key is that layout's letter; Ctrl
    // shortcuts go by the key's place, as other Windows apps do.
    const latin = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : "";
    const key = ctrl && !/^[a-z]$/i.test(e.key) && latin ? latin : e.key.toLowerCase();
    const handled = () => e.preventDefault();

    if (ctrl && !e.altKey) {
      if (key === "o") {
        handled();
        if (!e.repeat) void editor.openFiles();
      } else if (key === "n" && !e.shiftKey) {
        handled();
        if (!e.repeat && !isDragging()) editor.showNewCanvas(true);
      } else if (key === "f" && e.shiftKey) {
        handled();
        if (!e.repeat) editor.toggleFrameTiming();
      } else if (key === "v" && !e.shiftKey) {
        handled();
        if (!e.repeat && !isDragging()) void editor.paste();
      } else if (key === "c") {
        handled();
        if (!e.repeat && !isDragging()) void (e.shiftKey ? editor.copyImage() : editor.copy());
      } else if (key === "s" && !e.shiftKey) {
        handled();
        if (!e.repeat && !isDragging()) void editor.save();
      } else if (key === "s") {
        handled();
        if (!e.repeat && !isDragging()) void editor.saveProject();
      } else if (key === "z" && !e.shiftKey) {
        handled();
        if (!isDragging()) editor.undo();
      } else if (key === "y" || (key === "z" && e.shiftKey)) {
        handled();
        if (!isDragging()) editor.redo();
      } else if (key === "0") {
        handled();
        editor.fitToWindow();
      } else if (key === "1") {
        handled();
        editor.actualSize();
      } else if (key === "=" || key === "+") {
        handled();
        editor.zoomBy(1.25);
      } else if (key === "-") {
        handled();
        editor.zoomBy(0.8);
      } else if (key === "j") {
        handled();
        editor.duplicateLayer();
      } else if (key === "]") {
        handled();
        editor.raiseSelected(1);
      } else if (key === "[") {
        handled();
        editor.raiseSelected(-1);
      }
      return;
    }
    if (e.altKey) return;
    // With a control focused, Tab moves focus as usual (keyboard navigation); it toggles
    // the panels only when nothing is focused. Other plain keys belong to the control.
    if (e.key === "Tab" && isControl(e.target)) return;
    if (e.key !== "Tab" && usesPlainKey(e.target, e.key)) return;

    // The Scissors tool uses Enter, Backspace and Escape while a shape is being drawn.
    if (editor.tool === "scissors" && !e.shiftKey && editor.scissors.key(e.key)) {
      handled();
      return;
    }

    if (e.key === "F1" || (e.key === "?" && !isDragging())) {
      handled();
      editor.showShortcuts(true);
    } else if ((e.key === "[" || e.key === "]") && (editor.tool === "brush" || editor.tool === "eraser")) {
      handled();
      editor.stepBrushSize(e.key === "]" ? 1 : -1);
    } else if (e.key === "Tab") {
      handled();
      editor.togglePanels();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      handled();
      if (editor.selectedFileId) editor.removeFile();
      else editor.deleteLayer();
    } else if (e.key.startsWith("Arrow")) {
      if (!editor.selectedId) return;
      handled();
      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      editor.nudgeSelected(dx, dy);
    } else if (!e.shiftKey && key.length === 1) {
      // Switching tools in the middle of a drag would hand its release to the new tool.
      if (isDragging()) return;
      const tool = TOOLS.find((t) => t.key.toLowerCase() === key);
      if (tool) {
        handled();
        editor.setTool(tool.id);
      }
    }
  };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", altUp);
  window.addEventListener("pointermove", trackAlt);
  window.addEventListener("blur", altReset);
  return () => {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", altUp);
    window.removeEventListener("pointermove", trackAlt);
    window.removeEventListener("blur", altReset);
  };
}

/** True for a focused element that takes part in Tab navigation. */
function isControl(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target !== document.body && target.tabIndex >= 0;
}
