import { TOOLS, type Editor } from "../app/editor";
import { isEmpty } from "../model/document";
import { MAX_FEATHER } from "../model/cutout";
import { MAX_BRUSH_SIZE, MIN_BRUSH_SIZE, type BrushSettings } from "../app/painting";
import { Icon } from "./icons";
import { ValueField } from "./ValueField";
import { TextOptions } from "./TextOptions";

export function Toolbar({ editor }: { editor: Editor }) {
  const layer = editor.selectedLayer;
  return (
    <header class="toolbar" data-testid="toolbar">
      <div class="brand">Make-A-Meme</div>
      <div class="tools" role="toolbar" aria-label="Tools">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            class={`tool${editor.tool === t.id ? " active" : ""}`}
            data-testid={`tool-${t.id}`}
            aria-pressed={editor.tool === t.id}
            aria-disabled={t.comingIn ? "true" : undefined}
            title={t.comingIn ? `${t.label} (${t.key}) · coming in ${t.comingIn}` : `${t.label} (${t.key})`}
            onClick={() => editor.setTool(t.id)}
          >
            <Icon name={t.id} />
            <span class="tool-label">{t.label}</span>
          </button>
        ))}
      </div>
      <div class="tool-options" data-testid="tool-options">
        {editor.tool === "move" && (
          <>
            <span class="muted">{layer ? layer.name : "Click a layer to select it"}</span>
            <button class="opt" disabled={!layer} title="Flip horizontally" data-testid="flip-h" onClick={() => editor.flipSelected("x")}>
              <Icon name="flipH" />
            </button>
            <button class="opt" disabled={!layer} title="Flip vertically" data-testid="flip-v" onClick={() => editor.flipSelected("y")}>
              <Icon name="flipV" />
            </button>
            <button class="opt" disabled={!layer} title="Reset size and rotation" data-testid="reset-transform" onClick={() => editor.resetTransform()}>
              <Icon name="reset" />
            </button>
          </>
        )}
        {editor.tool === "scissors" && <ScissorsOptions editor={editor} />}
        {editor.tool === "brush" && <BrushOptions editor={editor} eraser={false} />}
        {editor.tool === "eraser" && <BrushOptions editor={editor} eraser={true} />}
        {editor.tool === "text" && <TextOptions editor={editor} />}
        {editor.tool === "crop" && <CropOptions editor={editor} />}
        {editor.tool === "eyedropper" && (
          <>
            <ColorField editor={editor} />
            <span class="muted">Click the canvas to pick the brush colour</span>
          </>
        )}
      </div>
      {editor.altHeld && (editor.tool === "brush" || editor.tool === "eraser") && (
        // Hangs below the tool bar while Alt is held, so it never pushes the options around.
        <span class="alt-hint" role="status" data-testid="alt-hint">
          {editor.tool === "eraser" ? "Restoring" : "Pick colour"}
        </span>
      )}
    </header>
  );
}

const CROP_GRID_KEY = "make-a-meme.cropGrid";

/** Whether the Crop tool's thirds grid was on last time (#111). */
export function loadCropGrid(): boolean {
  try {
    return localStorage.getItem(CROP_GRID_KEY) === "on";
  } catch {
    return false;
  }
}

function saveCropGrid(on: boolean): void {
  try {
    localStorage.setItem(CROP_GRID_KEY, on ? "on" : "off");
  } catch {
    /* storage unavailable: the grid just isn't remembered */
  }
}

/** Crop tool (#102): the frame's size, on or off, the thirds grid (#111), and Reset. */
function CropOptions({ editor }: { editor: Editor }) {
  const empty = isEmpty(editor.doc);
  const frame = editor.cropFrame;
  const max = editor.maxTextureSide;
  const size = (axis: "width" | "height") => (
    <ValueField
      value={frame[axis]}
      min={1}
      max={max}
      format={(v) => `${v}`}
      testid={`crop-${axis}`}
      disabled={empty}
      onPreview={(v) => editor.previewCrop({ ...frame, [axis]: v })}
      onCommit={(v) => editor.setCropSize(axis === "width" ? v : frame.width, axis === "height" ? v : frame.height)}
      onCancel={() => editor.cancelPreview()}
    />
  );
  return (
    <>
      <span class="opt-field" title="Size of the crop frame, in canvas pixels">
        <span>Size</span>
        {size("width")}
        <span class="muted">×</span>
        {size("height")}
      </span>
      <button
        class="opt"
        disabled={empty}
        aria-pressed={frame.enabled}
        title={frame.enabled ? "Turn the crop frame off (Copy and Save take the whole canvas)" : "Turn the crop frame on"}
        data-testid="crop-toggle"
        onClick={() => editor.toggleCrop()}
      >
        <Icon name={frame.enabled ? "eye" : "eyeOff"} />
      </button>
      <button
        class="opt"
        disabled={empty}
        aria-pressed={editor.cropGrid}
        title={editor.cropGrid ? "Hide the thirds grid" : "Show a thirds grid inside the frame"}
        data-testid="crop-grid-toggle"
        onClick={() => {
          editor.setCropGrid(!editor.cropGrid);
          saveCropGrid(editor.cropGrid);
        }}
      >
        <Icon name="grid" />
      </button>
      <button class="opt" disabled={empty} title="Put the crop frame back around the canvas" data-testid="crop-reset" onClick={() => editor.resetCrop()}>
        <Icon name="reset" />
      </button>
    </>
  );
}

function ScissorsOptions({ editor }: { editor: Editor }) {
  const layer = editor.selectedLayer;
  const cutout = layer?.cutout;
  return (
    <>
      <label class="opt-field" title="Soft edge width, in layer pixels">
        <span>Feather</span>
        <input
          type="range"
          min="0"
          max={MAX_FEATHER}
          step="1"
          value={cutout?.feather ?? 0}
          disabled={!cutout}
          data-testid="feather-slider"
          onPointerDown={() => editor.breakCoalescing()}
          onInput={(e) => editor.setFeather(Number(e.currentTarget.value), false)}
          onChange={(e) => editor.setFeather(Number(e.currentTarget.value), true)}
        />
        <output data-testid="feather-value">{cutout?.feather ?? 0}px</output>
      </label>
      <label class="opt-field" title="Keep the outside of the shape instead">
        <input
          type="checkbox"
          checked={cutout?.invert ?? false}
          disabled={!cutout}
          data-testid="invert-cutout"
          onChange={(e) => editor.setCutoutInverted(e.currentTarget.checked)}
        />
        <span>Invert</span>
      </label>
      <button class="opt text" disabled={!cutout} data-testid="crop-cutout" title="Trim the layer to the cut-out" onClick={() => void editor.cropToCutout()}>
        Crop to cut-out
      </button>
      <button class="opt text" disabled={!cutout} data-testid="remove-cutout" title="Show the whole image again" onClick={() => editor.removeCutout()}>
        Remove cut-out
      </button>
    </>
  );
}

function ColorField({ editor }: { editor: Editor }) {
  return (
    <label class="opt-field" title="Brush colour (Alt-click the canvas to pick one)">
      <span>Colour</span>
      <input
        type="color"
        value={editor.brushColorHex}
        data-testid="brush-color"
        onInput={(e) => editor.setBrushColor(e.currentTarget.value)}
      />
    </label>
  );
}

function BrushOptions({ editor, eraser }: { editor: Editor; eraser: boolean }) {
  const settings = eraser ? editor.eraserSettings : editor.brushSettings;
  const set = (patch: Partial<BrushSettings>) => (eraser ? editor.setEraserSettings(patch) : editor.setBrushSettings(patch));
  const percent = (v: number) => `${v}%`;
  return (
    <>
      {!eraser && <ColorField editor={editor} />}
      <BrushField
        label="Size"
        title="Diameter in canvas pixels ( [ and ] )"
        name="brush-size"
        min={MIN_BRUSH_SIZE}
        max={MAX_BRUSH_SIZE}
        value={settings.size}
        format={(v) => `${v}px`}
        set={(v) => set({ size: v })}
      />
      <BrushField
        label="Hard"
        title="Hardness: a hard or soft edge"
        name="brush-hardness"
        min={0}
        max={100}
        value={Math.round(settings.hardness * 100)}
        format={percent}
        set={(v) => set({ hardness: v / 100 })}
      />
      <BrushField
        label={eraser ? "Strength" : "Opacity"}
        title={eraser ? "How much one stroke erases (hold Alt and drag to bring erased pixels back)" : "How strongly one stroke covers"}
        name="brush-opacity"
        min={1}
        max={100}
        value={Math.round(settings.opacity * 100)}
        format={percent}
        set={(v) => set({ opacity: v / 100 })}
      />
    </>
  );
}

interface BrushFieldProps {
  label: string;
  title: string;
  /** Test ids: `${name}` for the slider, `${name}-value` for the number. */
  name: string;
  min: number;
  max: number;
  value: number;
  format: (v: number) => string;
  set: (v: number) => void;
}

/** A brush option: a slider, and a number that can be clicked to type a value. */
function BrushField(p: BrushFieldProps) {
  return (
    <label class="opt-field brush-field" title={p.title}>
      <span>{p.label}</span>
      <input
        type="range"
        min={p.min}
        max={p.max}
        step="1"
        value={p.value}
        data-testid={p.name}
        onInput={(e) => p.set(Number(e.currentTarget.value))}
      />
      <ValueField
        value={p.value}
        min={p.min}
        max={p.max}
        format={p.format}
        testid={`${p.name}-value`}
        onPreview={p.set}
        onCommit={p.set}
        onCancel={p.set}
      />
    </label>
  );
}
