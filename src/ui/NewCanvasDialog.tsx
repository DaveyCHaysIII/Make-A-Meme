import { useEffect, useRef, useState } from "preact/hooks";
import type { Editor } from "../app/editor";
import { CANVAS_PRESETS, clampCanvasSide, DEFAULT_NEW_CANVAS, type CanvasBackground } from "../model/new-canvas";

const toHex = (c: readonly [number, number, number]) => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
const fromHex = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** New canvas (Ctrl+N, #85): a size, or a preset, and a transparent or coloured background. */
export function NewCanvasDialog({ editor }: { editor: Editor }) {
  if (!editor.newCanvasOpen) return null;
  return <Dialog editor={editor} />;
}

function Dialog({ editor }: { editor: Editor }) {
  const max = editor.maxImportSide;
  const [width, setWidth] = useState(String(DEFAULT_NEW_CANVAS.width));
  const [height, setHeight] = useState(String(DEFAULT_NEW_CANVAS.height));
  const [colour, setColour] = useState<readonly [number, number, number]>([255, 255, 255]);
  const [filled, setFilled] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.select(), []);

  const w = clampCanvasSide(Number(width), max, DEFAULT_NEW_CANVAS.width);
  const h = clampCanvasSide(Number(height), max, DEFAULT_NEW_CANVAS.height);
  const background: CanvasBackground = filled ? colour : null;
  const close = () => editor.showNewCanvas(false);
  const create = () => editor.createCanvas({ width: w, height: h, background });

  return (
    <div class="modal-backdrop" data-testid="new-canvas-backdrop" onClick={(e) => e.target === e.currentTarget && close()}>
      <form
        class="modal new-canvas"
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-canvas-title"
        data-testid="new-canvas"
        // Sizes are rounded and kept inside the limits rather than refused (clampCanvasSide).
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            close();
          }
        }}
      >
        <header>
          <h2 id="new-canvas-title">New canvas</h2>
        </header>
        <div class="presets" role="group" aria-label="Size presets">
          {CANVAS_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              class={`text-btn${w === p.width && h === p.height ? " active" : ""}`}
              data-testid={`canvas-preset-${p.label.replace(":", "x")}`}
              title={`${p.width} × ${p.height}`}
              onClick={() => {
                setWidth(String(p.width));
                setHeight(String(p.height));
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div class="size-row">
          <label>
            <span>Width</span>
            <input ref={first} type="number" min={1} max={max} step={1} value={width} data-testid="canvas-width" onInput={(e) => setWidth(e.currentTarget.value)} />
          </label>
          <span class="muted">×</span>
          <label>
            <span>Height</span>
            <input type="number" min={1} max={max} step={1} value={height} data-testid="canvas-height" onInput={(e) => setHeight(e.currentTarget.value)} />
          </label>
          <span class="muted">px</span>
        </div>
        <fieldset class="background">
          <legend>Background</legend>
          <label>
            <input type="radio" name="bg" checked={!filled} data-testid="canvas-transparent" onChange={() => setFilled(false)} />
            <span>Transparent</span>
          </label>
          <label>
            <input type="radio" name="bg" checked={filled} data-testid="canvas-filled" onChange={() => setFilled(true)} />
            <span>Colour</span>
            <input
              type="color"
              value={toHex(colour)}
              data-testid="canvas-colour"
              aria-label="Background colour"
              onInput={(e) => {
                setColour(fromHex(e.currentTarget.value));
                setFilled(true);
              }}
            />
          </label>
        </fieldset>
        <p class="muted note">
          Up to {max.toLocaleString("en-US")} px a side. This replaces what's on the canvas; Ctrl+Z brings it back.
        </p>
        <footer>
          <button type="button" class="text-btn" data-testid="new-canvas-cancel" onClick={close}>
            Cancel
          </button>
          <button type="submit" class="text-btn primary" data-testid="new-canvas-create">
            Create {w} × {h}
          </button>
        </footer>
      </form>
    </div>
  );
}
