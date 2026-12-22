import { useEffect, useRef, useState } from "preact/hooks";
import { missingFontMessage } from "../app/text-editing";
import type { Editor } from "../app/editor";
import {
  clampAdjustments,
  clampFilters,
  isNeutral,
  hasFilters,
  NEUTRAL_ADJUSTMENTS,
  NO_FILTERS,
  POSTERIZE_MAX,
  POSTERIZE_MIN,
  type Adjustments,
  type Filters,
} from "../model/adjust";
import { BLEND_MODES, type BlendMode, type Layer, type LayerPatch } from "../model/document";
import { onNativeFileHover } from "../platform/drop";
import { Icon } from "./icons";
import { ValueField } from "./ValueField";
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
        <>
          <CropRow editor={editor} />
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
        </>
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

/**
 * The crop frame, pinned above the layers (#102). Click it for the Crop tool; its eye turns
 * the frame on or off, like hiding a layer.
 */
function CropRow({ editor }: { editor: Editor }) {
  const frame = editor.cropFrame;
  return (
    <div
      class={`layer crop-row${editor.tool === "crop" ? " selected" : ""}${frame.enabled ? "" : " hidden-layer"}`}
      data-testid="crop-row"
      data-enabled={frame.enabled ? "true" : "false"}
      title="Crop frame: what Copy and Save take. Click to edit it (C)"
      onClick={() => editor.setTool("crop")}
    >
      <button
        class="icon-btn eye"
        data-testid="crop-row-toggle"
        title={frame.enabled ? "Turn the crop frame off" : "Turn the crop frame on"}
        aria-pressed={frame.enabled}
        onClick={(e) => {
          e.stopPropagation();
          editor.toggleCrop();
        }}
      >
        <Icon name={frame.enabled ? "eye" : "eyeOff"} />
      </button>
      <div class="thumb small crop-thumb">
        <Icon name="crop" />
      </div>
      <span class="layer-name">Crop frame</span>
      <span class="badge" data-testid="crop-row-size">
        {frame.width} × {frame.height}
      </span>
    </div>
  );
}

function LayerRow({ editor, layer, selected, index, dropTarget, onDragRow }: RowProps) {
  const [renaming, setRenaming] = useState(false);
  // Enter, Escape and blur can all fire for one edit (removing the input blurs it).
  // Only the first one counts.
  const renameDone = useRef(true);
  const thumb = editor.layerThumb(layer);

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
      <div class="thumb small">
        {layer.kind === "text" ? (
          <span class="text-thumb" data-testid="text-thumb" style={{ color: layer.style.fill, WebkitTextStroke: `1px ${layer.style.outline}` }}>
            T
          </span>
        ) : thumb ? (
          <img src={thumb} alt="" draggable={false} />
        ) : null}
      </div>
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
      <Slider
        editor={editor}
        layer={layer}
        name="opacity"
        label="Opacity"
        undoLabel="Change opacity"
        min={0}
        max={100}
        value={pct}
        format={(v) => `${v}%`}
        patch={(v) => ({ opacity: v / 100 })}
      />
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
      {layer.kind === "text" && editor.text.fonts.state(layer.style.font) === "missing" && (
        <p class="prop-warning" data-testid="missing-font">
          {missingFontMessage(layer.style.font)}
        </p>
      )}
      <AdjustControls editor={editor} layer={layer} />
      <FilterControls editor={editor} layer={layer} />
    </section>
  );
}

interface SliderProps {
  editor: Editor;
  layer: Layer;
  /** Names the undo step's coalescing key and the test ids (`${name}-slider`, `${name}-value`). */
  name: string;
  label: string;
  undoLabel: string;
  min: number;
  max: number;
  value: number;
  disabled?: boolean;
  /** The value typing "off" means, for sliders that can be off. */
  off?: number;
  format: (v: number) => string;
  patch: (v: number) => LayerPatch;
}

/**
 * A slider that previews while dragged and commits one undo step per drag. Arrow keys make
 * one step per run of presses. The number beside it can be clicked to type a value.
 */
function Slider(p: SliderProps) {
  return (
    <label class="prop">
      <span>{p.label}</span>
      <input
        type="range"
        min={p.min}
        max={p.max}
        value={p.value}
        disabled={p.disabled}
        data-testid={`${p.name}-slider`}
        onPointerDown={() => p.editor.breakCoalescing()}
        onInput={(e) => p.editor.previewLayer(p.layer.id, p.patch(Number(e.currentTarget.value)))}
        onChange={(e) => p.editor.updateLayer(p.layer.id, p.patch(Number(e.currentTarget.value)), p.undoLabel, `${p.name}:${p.layer.id}`)}
      />
      <ValueField
        value={p.value}
        min={p.min}
        max={p.max}
        format={p.format}
        off={p.off}
        disabled={p.disabled}
        testid={`${p.name}-value`}
        onPreview={(v) => p.editor.previewLayer(p.layer.id, p.patch(v))}
        onCancel={() => p.editor.cancelPreview()}
        onCommit={(v) => {
          // A typed value is its own undo step.
          p.editor.breakCoalescing();
          p.editor.updateLayer(p.layer.id, p.patch(v), p.undoLabel, `${p.name}:${p.layer.id}`);
        }}
      />
    </label>
  );
}

const signed = (v: number) => (v > 0 ? `+${v}` : `${v}`);

function AdjustControls({ editor, layer }: { editor: Editor; layer: Layer }) {
  const a = layer.adjust ?? NEUTRAL_ADJUSTMENTS;
  const set = (change: Partial<Adjustments>): LayerPatch => ({ adjust: clampAdjustments({ ...a, ...change }) });
  const common = { editor, layer };
  return (
    <div class="prop-group" data-testid="adjustments">
      <div class="prop-head">
        <h4>Adjust</h4>
        <button
          class="text-btn"
          data-testid="reset-adjustments"
          disabled={isNeutral(layer.adjust)}
          onClick={() => editor.updateLayer(layer.id, { adjust: undefined }, "Reset adjustments")}
        >
          Reset
        </button>
      </div>
      <Slider {...common} name="brightness" label="Bright" undoLabel="Change brightness" min={-100} max={100} value={Math.round(a.brightness * 100)} format={signed} patch={(v) => set({ brightness: v / 100 })} />
      <Slider {...common} name="contrast" label="Contrast" undoLabel="Change contrast" min={-100} max={100} value={Math.round(a.contrast * 100)} format={signed} patch={(v) => set({ contrast: v / 100 })} />
      <Slider {...common} name="saturation" label="Satur." undoLabel="Change saturation" min={0} max={200} value={Math.round(a.saturation * 100)} disabled={a.bw} format={(v) => `${v}%`} patch={(v) => set({ saturation: v / 100 })} />
      <Slider {...common} name="hue" label="Hue" undoLabel="Change hue" min={-180} max={180} value={Math.round(a.hue)} format={(v) => `${signed(v)}°`} patch={(v) => set({ hue: v })} />
      <label class="prop check">
        <input
          type="checkbox"
          checked={a.bw}
          data-testid="bw-toggle"
          onChange={(e) => editor.updateLayer(layer.id, set({ bw: e.currentTarget.checked }), e.currentTarget.checked ? "Black & white" : "Back to colour")}
        />
        <span>Black &amp; white</span>
      </label>
    </div>
  );
}

/** The one-click deep fry: very fried, and a little crusty. */
const DEEP_FRIED: Filters = { deepFry: 1, jpeg: 0.4, posterize: 0 };

function FilterControls({ editor, layer }: { editor: Editor; layer: Layer }) {
  const f = layer.filters ?? NO_FILTERS;
  const set = (change: Partial<Filters>): LayerPatch => {
    const next = clampFilters({ ...f, ...change });
    return { filters: hasFilters(next) ? next : undefined };
  };
  const common = { editor, layer };
  return (
    <div class="prop-group" data-testid="filters">
      <div class="prop-head">
        <h4>Filters</h4>
        <button
          class="text-btn"
          data-testid="deep-fry"
          title="Deep fry: crank the saturation, contrast and sharpening, add noise and JPEG"
          onClick={() => editor.updateLayer(layer.id, set({ deepFry: DEEP_FRIED.deepFry, jpeg: Math.max(f.jpeg, DEEP_FRIED.jpeg) }), "Deep fry")}
        >
          Deep fry
        </button>
        <button
          class="text-btn"
          data-testid="reset-filters"
          disabled={!hasFilters(layer.filters)}
          onClick={() => editor.updateLayer(layer.id, { filters: undefined }, "Remove filters")}
        >
          Reset
        </button>
      </div>
      <Slider {...common} name="deepfry" label="Fry" undoLabel="Change deep-fry" min={0} max={100} value={Math.round(f.deepFry * 100)} format={(v) => `${v}%`} patch={(v) => set({ deepFry: v / 100 })} />
      <Slider {...common} name="jpeg" label="JPEG" undoLabel="Needs more JPEG" min={0} max={100} value={Math.round(f.jpeg * 100)} off={0} format={(v) => (v === 0 ? "Off" : `${v}%`)} patch={(v) => set({ jpeg: v / 100 })} />
      <Slider
        {...common}
        name="posterize"
        label="Poster"
        undoLabel="Change posterize"
        min={POSTERIZE_MIN - 1}
        max={POSTERIZE_MAX}
        value={f.posterize >= POSTERIZE_MIN ? f.posterize : POSTERIZE_MIN - 1}
        off={POSTERIZE_MIN - 1}
        format={(v) => (v < POSTERIZE_MIN ? "Off" : `${v}`)}
        patch={(v) => set({ posterize: v < POSTERIZE_MIN ? 0 : v })}
      />
    </div>
  );
}
