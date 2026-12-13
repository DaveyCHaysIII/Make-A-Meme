import { useEffect, useRef, useState } from "preact/hooks";
import type { Editor } from "../app/editor";
import { BLEND_MODES, type BlendMode, type Layer } from "../model/document";
import { onNativeFileHover } from "../platform/drop";
import { Icon } from "./icons";
import { hitTest, trackPointerDrag } from "./pointer-drag";

export function LayersPanel({ editor }: { editor: Editor }) {
  const doc = editor.displayDoc;
  // Topmost first, as in every image editor.
  const rows = doc.layers.map((layer, index) => ({ layer, index })).reverse();
  const [dragOver, setDragOver] = useState<number | null>(null);
  // A photo dragged in from the desktop: highlight the panel, and place it as a layer on drop.
  const [dropping, setDropping] = useState(false);
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
  // Linux: desktop drags arrive natively, not as drag events (src/platform/drop.ts). The drop
  // itself is placed by canvas-input; here we only show the highlight.
  useEffect(
    () =>
      onNativeFileHover({
        over: (x, y) => setDropping(hitTest(x, y, '[data-testid="layers-panel"]') !== null),
        leave: () => setDropping(false),
      }),
    [],
  );

  return (
    <aside
      class={`panel layers${dropping ? " dropping" : ""}`}
      data-testid="layers-panel"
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
        void editor.import(Array.from(e.dataTransfer?.files ?? []), {});
      }}
    >
      <div class="panel-head">
        <h2>Layers</h2>
        <button class="icon-btn" title="Duplicate layer (Ctrl+J)" data-testid="duplicate-layer" disabled={!editor.selectedId} onClick={() => editor.duplicateLayer()}>
          <Icon name="duplicate" />
        </button>
        <button class="icon-btn" title="Delete layer (Delete)" data-testid="delete-layer" disabled={!editor.selectedId} onClick={() => editor.deleteLayer()}>
          <Icon name="trash" />
        </button>
      </div>
      {rows.length === 0 ? (
        <p class="panel-empty">No layers yet.</p>
      ) : (
        <ul class="layer-list" data-testid="layer-list">
          {rows.map(({ layer, index }) => (
            <LayerRow
              key={layer.id}
              editor={editor}
              layer={layer}
              selected={layer.id === editor.selectedId}
              index={index}
              dropTarget={dragOver === index}
              onDragRow={(down) => {
                // The row under the pointer, as its index in the bottom-to-top stack.
                const rowAt = (x: number, y: number) => {
                  const i = Number(hitTest(x, y, '[data-testid="layer-row"]')?.dataset.index);
                  return Number.isInteger(i) ? i : null;
                };
                trackPointerDrag(down, {
                  move: (x, y) => setDragOver(rowAt(x, y)),
                  end: (x, y) => {
                    setDragOver(null);
                    const to = rowAt(x, y);
                    // The dragged layer ends up selected, as a click on it would.
                    editor.select(layer.id);
                    if (to !== null && to !== index) editor.reorderLayer(layer.id, to);
                  },
                  cancel: () => setDragOver(null),
                });
              }}
            />
          ))}
        </ul>
      )}
      <Properties editor={editor} />
    </aside>
  );
}

interface RowProps {
  editor: Editor;
  layer: Layer;
  selected: boolean;
  /** Position in the bottom-to-top stack. */
  index: number;
  dropTarget: boolean;
  onDragRow: (down: PointerEvent) => void;
}

function LayerRow({ editor, layer, selected, index, dropTarget, onDragRow }: RowProps) {
  const [renaming, setRenaming] = useState(false);
  // Enter, Escape and blur can all fire for one edit (removing the input blurs it).
  // Only the first one counts.
  const renameDone = useRef(true);
  const thumb = editor.thumbFor(layer.imageId);

  const startRename = () => {
    renameDone.current = false;
    setRenaming(true);
  };
  const finishRename = (value: string | null) => {
    if (renameDone.current) return;
    renameDone.current = true;
    setRenaming(false);
    const name = value?.trim();
    if (name && name !== layer.name) editor.updateLayer(layer.id, { name }, "Rename layer");
  };

  return (
    <li
      class={`layer${selected ? " selected" : ""}${layer.visible ? "" : " hidden-layer"}${dropTarget ? " drop-target" : ""}`}
      data-testid="layer-row"
      data-name={layer.name}
      data-index={index}
      onClick={() => editor.select(layer.id)}
      onPointerDown={(e) => {
        // Buttons, the rename box and other controls in the row keep their own behaviour.
        if (renaming || (e.target as HTMLElement).closest("button, input, select")) return;
        onDragRow(e);
      }}
    >
      <button
        class="icon-btn eye"
        data-testid="toggle-visibility"
        title={layer.visible ? "Hide layer" : "Show layer"}
        aria-pressed={layer.visible}
        onClick={(e) => {
          e.stopPropagation();
          editor.updateLayer(layer.id, { visible: !layer.visible }, layer.visible ? "Hide layer" : "Show layer");
        }}
      >
        <Icon name={layer.visible ? "eye" : "eyeOff"} />
      </button>
      <div class="thumb small">{thumb ? <img src={thumb} alt="" draggable={false} /> : null}</div>
      {renaming ? (
        <input
          class="rename"
          data-testid="rename-input"
          value={layer.name}
          ref={(el) => el?.select()}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Enter") finishRename(e.currentTarget.value);
            if (e.key === "Escape") finishRename(null);
          }}
          onBlur={(e) => finishRename(e.currentTarget.value)}
        />
      ) : (
        <span class="layer-name" title="Double-click to rename" onDblClick={startRename}>
          {layer.name}
        </span>
      )}
      {layer.cutout && (
        <span class="cut-badge" data-testid="cutout-badge" title="Has a cut-out">
          ✂
        </span>
      )}
      {layer.blendMode !== "normal" && <span class="badge">{layer.blendMode}</span>}
    </li>
  );
}

function Properties({ editor }: { editor: Editor }) {
  const layer = editor.selectedLayer;
  if (!layer) return null;
  const pct = Math.round(layer.opacity * 100);
  return (
    <section class="properties" data-testid="properties">
      <h3>Properties</h3>
      <label class="prop">
        <span>Opacity</span>
        <input
          type="range"
          min="0"
          max="100"
          value={pct}
          data-testid="opacity-slider"
          // Each drag of the slider is its own undo step.
          onPointerDown={() => editor.breakCoalescing()}
          onInput={(e) => editor.previewLayer(layer.id, { opacity: Number(e.currentTarget.value) / 100 })}
          onChange={(e) =>
            editor.updateLayer(layer.id, { opacity: Number(e.currentTarget.value) / 100 }, "Change opacity", `opacity:${layer.id}`)
          }
        />
        <output data-testid="opacity-value">{pct}%</output>
      </label>
      <label class="prop">
        <span>Blend</span>
        <select
          data-testid="blend-select"
          value={layer.blendMode}
          onChange={(e) => editor.updateLayer(layer.id, { blendMode: e.currentTarget.value as BlendMode }, "Change blend mode")}
        >
          {BLEND_MODES.map((m) => (
            <option key={m} value={m}>
              {m[0]!.toUpperCase() + m.slice(1)}
            </option>
          ))}
        </select>
      </label>
      <p class="muted transform-readout" data-testid="transform-readout">
        {Math.round(layer.width * Math.abs(layer.transform.scaleX))} × {Math.round(layer.height * Math.abs(layer.transform.scaleY))} px ·{" "}
        {Math.round((layer.transform.rotation * 180) / Math.PI)}°
      </p>
    </section>
  );
}
