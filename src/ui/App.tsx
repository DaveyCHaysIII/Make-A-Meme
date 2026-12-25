import { useEffect, useRef } from "preact/hooks";
import type { CanvasInput } from "../app/canvas-input";
import type { Editor } from "../app/editor";
import { attachShortcuts } from "../app/shortcuts";
import { CanvasView } from "./CanvasView";
import { FilesPanel } from "./FilesPanel";
import { LayersPanel } from "./LayersPanel";
import { NewCanvasDialog } from "./NewCanvasDialog";
import { PromptDialog } from "./PromptDialog";
import { ShortcutSheet } from "./ShortcutSheet";
import { StatusBar } from "./StatusBar";
import { loadCropGrid, Toolbar } from "./Toolbar";
import { useEditor } from "./use-editor";

const WIDTHS_KEY = "make-a-meme.panelWidths";
const MIN_PANEL = 140;
const MAX_PANEL = 480;

function loadWidths(): { files: number; layers: number } {
  try {
    const w = JSON.parse(localStorage.getItem(WIDTHS_KEY) ?? "");
    if (typeof w.files === "number" && typeof w.layers === "number") return w;
  } catch {
    /* first run */
  }
  return { files: 200, layers: 240 };
}

export function App({ editor }: { editor: Editor }) {
  useEditor(editor);
  useEffect(() => editor.setCropGrid(loadCropGrid()), [editor]);
  const shell = useRef<HTMLDivElement>(null);
  const input = useRef<CanvasInput | null>(null);
  const widths = useRef(loadWidths());

  useEffect(() => {
    const detach = attachShortcuts(editor, () => (input.current?.moveTool.dragging ?? false) || (input.current?.cropTool.dragging ?? false) || editor.scissors.draggingPoint || editor.brush.stroking);
    // Shortcuts and canvas input (attached in a child's effect, which runs first) are live now.
    document.documentElement.dataset.ready = "true";
    return detach;
  }, [editor]);

  const applyWidths = () => {
    shell.current?.style.setProperty("--files-w", `${widths.current.files}px`);
    shell.current?.style.setProperty("--layers-w", `${widths.current.layers}px`);
  };
  useEffect(applyWidths, []);

  const startResize = (side: "files" | "layers") => (e: PointerEvent) => {
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const start = widths.current[side];
    const move = (ev: PointerEvent) => {
      const dx = side === "files" ? ev.clientX - startX : startX - ev.clientX;
      widths.current = { ...widths.current, [side]: Math.min(MAX_PANEL, Math.max(MIN_PANEL, start + dx)) };
      applyWidths();
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("lostpointercapture", up);
      localStorage.setItem(WIDTHS_KEY, JSON.stringify(widths.current));
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    // Capture can be lost without a pointerup (alt-tab); end the resize then too.
    el.addEventListener("lostpointercapture", up);
  };

  return (
    <div class={`shell${editor.panelsHidden ? " panels-hidden" : ""}`} ref={shell} data-testid="shell">
      <Toolbar editor={editor} />
      <FilesPanel editor={editor} />
      <div class="resizer" data-testid="resize-files" onPointerDown={startResize("files")} />
      <CanvasView editor={editor} onInput={(i) => (input.current = i)} />
      <div class="resizer" data-testid="resize-layers" onPointerDown={startResize("layers")} />
      <LayersPanel editor={editor} />
      <StatusBar editor={editor} />
      <NewCanvasDialog editor={editor} />
      <ShortcutSheet editor={editor} />
      <PromptDialog editor={editor} />
    </div>
  );
}
