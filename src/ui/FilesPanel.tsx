import { useEffect, useState } from "preact/hooks";
import type { Editor } from "../app/editor";
import { onNativeFileHover } from "../platform/drop";
import { Icon } from "./icons";
import { hitTest, trackPointerDrag } from "./pointer-drag";

/** A Files panel entry being dragged toward the canvas, drawn as a thumbnail under the pointer. */
interface FileDrag {
  thumbUrl: string | undefined;
  x: number;
  y: number;
  overCanvas: boolean;
}

export function FilesPanel({ editor }: { editor: Editor }) {
  const [dropping, setDropping] = useState(false);
  const [drag, setDrag] = useState<FileDrag | null>(null);
  const files = editor.files.list;
  const overCanvas = (x: number, y: number) => hitTest(x, y, '[data-testid="viewport"]') !== null;
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
  // Linux: desktop drags arrive natively, not as drag events (src/platform/drop.ts). The drop
  // itself is imported by canvas-input; here we only show the highlight.
  useEffect(
    () =>
      onNativeFileHover({
        over: (x, y) => setDropping(hitTest(x, y, '[data-testid="files-panel"]') !== null),
        leave: () => setDropping(false),
      }),
    [],
  );

  return (
    <aside
      class={`panel files${dropping ? " dropping" : ""}`}
      data-testid="files-panel"
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => {
        // dragleave also fires when moving onto a child; only clear when leaving the panel.
        const to = e.relatedTarget as Node | null;
        if (!to || !e.currentTarget.contains(to)) setDropping(false);
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        setDropping(false);
        void editor.import(Array.from(e.dataTransfer?.files ?? []));
      }}
    >
      <div class="panel-head">
        <h2>Files</h2>
        <button class="icon-btn" title="New blank canvas (Ctrl+N)" data-testid="new-canvas-button" onClick={() => editor.showNewCanvas(true)}>
          <Icon name="newCanvas" />
        </button>
        <button class="icon-btn" title="Open images (Ctrl+O)" data-testid="import-button" onClick={() => void editor.openFiles()}>
          <Icon name="plus" />
        </button>
      </div>
      {files.length === 0 ? (
        <p class="panel-empty">Images you open, drop or paste appear here.</p>
      ) : (
        <ul class="file-list">
          {files.map((f) => (
            <li
              key={f.id}
              class={`file${f.id === editor.selectedFileId ? " selected" : ""}`}
              data-testid="file-item"
              title={`${f.name} · ${f.width}×${f.height}\nDouble-click or drag onto the canvas to add as a layer; Delete removes it`}
              onClick={() => editor.selectFile(f.id)}
              onDblClick={() => editor.placeFile(f.id)}
              onPointerDown={(e) =>
                trackPointerDrag(e, {
                  move: (x, y) => setDrag({ thumbUrl: f.thumbUrl, x, y, overCanvas: overCanvas(x, y) }),
                  end: (x, y) => {
                    setDrag(null);
                    if (overCanvas(x, y)) editor.placeFileAt(f.id, x, y);
                  },
                  cancel: () => setDrag(null),
                })
              }
            >
              <div class="thumb">{f.thumbUrl ? <img src={f.thumbUrl} alt="" draggable={false} /> : null}</div>
              <div class="file-meta">
                <span class="file-name">{f.name}</span>
                <span class="muted">
                  {f.width}×{f.height}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {drag && (
        <div
          class={`file-drag-ghost${drag.overCanvas ? " over-canvas" : ""}`}
          data-testid="file-drag-ghost"
          style={{ left: `${drag.x}px`, top: `${drag.y}px` }}
        >
          {drag.thumbUrl ? <img src={drag.thumbUrl} alt="" /> : null}
        </div>
      )}
    </aside>
  );
}
