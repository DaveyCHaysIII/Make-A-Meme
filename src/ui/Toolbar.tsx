import { TOOLS, type Editor } from "../app/editor";
import { MAX_FEATHER } from "../model/cutout";
import { MAX_BRUSH_SIZE, MIN_BRUSH_SIZE, type BrushSettings } from "../app/painting";
import { Icon } from "./icons";

export function Toolbar({ editor }: { editor: Editor }) {
  const layer = editor.selectedLayer;
  return (
    <header class="toolbar" data-testid="toolbar">
      <div class="brand">MemeForge</div>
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
        {editor.tool === "eyedropper" && (
          <>
            <ColorField editor={editor} />
            <span class="muted">Click the canvas to pick the brush colour</span>
          </>
        )}
      </div>
    </header>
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
  const percent = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <>
      {eraser && (
        <span class="muted" title="Hold Alt and drag to bring erased pixels back">
          Alt: restore
        </span>
      )}
      {!eraser && <ColorField editor={editor} />}
      <label class="opt-field brush-field" title="Diameter in canvas pixels ( [ and ] )">
        <span>Size</span>
        <input
          type="range"
          min={MIN_BRUSH_SIZE}
          max={MAX_BRUSH_SIZE}
          step="1"
          value={settings.size}
          data-testid="brush-size"
          onInput={(e) => set({ size: Number(e.currentTarget.value) })}
        />
        <output data-testid="brush-size-value">{settings.size}px</output>
      </label>
      <label class="opt-field brush-field" title="Hardness: a hard or soft edge">
        <span>Hard</span>
        <input
          type="range"
          min="0"
          max="100"
          step="1"
          value={Math.round(settings.hardness * 100)}
          data-testid="brush-hardness"
          onInput={(e) => set({ hardness: Number(e.currentTarget.value) / 100 })}
        />
        <output data-testid="brush-hardness-value">{percent(settings.hardness)}</output>
      </label>
      <label class="opt-field brush-field" title={eraser ? "How much one stroke erases" : "How strongly one stroke covers"}>
        <span>{eraser ? "Strength" : "Opacity"}</span>
        <input
          type="range"
          min="1"
          max="100"
          step="1"
          value={Math.round(settings.opacity * 100)}
          data-testid="brush-opacity"
          onInput={(e) => set({ opacity: Number(e.currentTarget.value) / 100 })}
        />
        <output data-testid="brush-opacity-value">{percent(settings.opacity)}</output>
      </label>
    </>
  );
}
