import { Fragment } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { attachCanvasInput, type CanvasInput } from "../app/canvas-input";
import type { Editor } from "../app/editor";
import { isEmpty } from "../model/document";
import { docToScreen } from "../render/view";
import { handleLocal, SCALE_HANDLES, type ScaleHandle } from "../tools/transform-math";
import { apply, layerToDoc } from "../model/transform";
import type { Point } from "../model/cutout";
import { isTextLayer } from "../model/document";
import { cssFont } from "../render/text";
import { MAX_TEXT_LENGTH, pasteFits } from "../model/text";
import { CROP_HANDLES, type CropHandle } from "../model/crop";

const CURSORS: Record<ScaleHandle, string> = {
  nw: "nwse-resize",
  se: "nwse-resize",
  ne: "nesw-resize",
  sw: "nesw-resize",
  n: "ns-resize",
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
};

/** The crop frame's corner brackets: arm length, and the grab area around each mark (CSS px). */
const CROP_ARM = 18;
const CROP_GRIP = 16;

/** How far (CSS px) the rotate handle sits outside the layer's top edge. */
const ROTATE_OFFSET = 28;

export function CanvasView({ editor, onInput }: { editor: Editor; onInput: (input: CanvasInput) => void }) {
  const area = useRef<HTMLElement>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const el = area.current!;
    el.prepend(editor.canvas);
    const input = attachCanvasInput(editor, el, setDragging);
    onInput(input);
    editor.requestRender();
    // The canvas area never scrolls: the view pans instead. Without this the browser scrolls
    // it to keep a text box's caret in sight, and the picture and the view no longer line up (#84).
    const unscroll = () => {
      if (el.scrollTop !== 0 || el.scrollLeft !== 0) {
        el.scrollTop = 0;
        el.scrollLeft = 0;
      }
    };
    el.addEventListener("scroll", unscroll);
    return () => {
      el.removeEventListener("scroll", unscroll);
      input.dispose();
    };
  }, [editor]);

  return (
    <main class={`viewport tool-${editor.tool}`} ref={area} data-testid="viewport">
      {editor.tool === "move" && <TransformOverlay editor={editor} />}
      {editor.text.session && <TextBox key={editor.text.session.layer.id} editor={editor} />}
      {editor.tool === "text" && !editor.text.session && !isEmpty(editor.doc) && (
        <div class="canvas-hint" data-testid="text-hint">
          Click to add text · click text to edit it
        </div>
      )}
      {editor.tool === "scissors" && <ScissorsOverlay editor={editor} />}
      {editor.tool === "crop" && !isEmpty(editor.doc) && <CropOverlay editor={editor} />}
      {editor.tool === "crop" && !isEmpty(editor.doc) && (
        <div class="canvas-hint" data-testid="crop-hint">
          {editor.cropFrame.enabled
            ? "Drag the edges to crop · Copy and Save take what's inside"
            : editor.doc.crop
              ? "The crop frame is off: Copy and Save take the whole canvas"
              : "Drag the edges to crop"}
        </div>
      )}
      {(editor.tool === "brush" || editor.tool === "eraser") && <BrushOverlay editor={editor} />}
      {editor.tool === "scissors" && !isEmpty(editor.doc) && (
        <div class="canvas-hint" data-testid="scissors-hint">
          {scissorsHint(editor)}
        </div>
      )}
      {isEmpty(editor.doc) && (
        <div class="hint" data-testid="empty-hint">
          <p class="hint-title">Drop images here</p>
          <p>
            or press <kbd>Ctrl</kbd>+<kbd>O</kbd> to open files
          </p>
          <p>
            <button
              class="link"
              data-testid="new-canvas-hint"
              // The canvas area handles pointer presses itself (pan, tools); this one is the button's.
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => editor.showNewCanvas(true)}
            >
              Start a blank canvas
            </button>{" "}
            (<kbd>Ctrl</kbd>+<kbd>N</kbd>)
          </p>
        </div>
      )}
      <div class={`drop-overlay${dragging ? " visible" : ""}`} data-testid="drop-overlay">
        <p>Drop to add as layers</p>
      </div>
    </main>
  );
}

const CROP_CURSORS: Record<CropHandle, string> = CURSORS;

/** The crop frame's outline and handles (#102). The darkening outside it is drawn by the GPU. */
function CropOverlay({ editor }: { editor: Editor }) {
  const frame = editor.cropFrame;
  const view = editor.view;
  const [x0, y0] = docToScreen(view, frame.x, frame.y);
  const [x1, y1] = docToScreen(view, frame.x + frame.width, frame.y + frame.height);
  const at = (h: CropHandle): [number, number] => {
    const [lx, ly] = handleLocal(h, 1, 1);
    return [x0 + lx * (x1 - x0), y0 + ly * (y1 - y0)];
  };
  const w = x1 - x0;
  const h = y1 - y0;
  // Arm length of the corner brackets and half-length of the edge bars, shorter on a small frame.
  const arm = Math.max(4, Math.min(CROP_ARM, Math.abs(w) / 3, Math.abs(h) / 3));
  const mark = (handle: CropHandle): string => {
    const [x, y] = at(handle);
    const sx = handle.includes("w") ? 1 : -1;
    const sy = handle.includes("n") ? 1 : -1;
    if (handle.length === 2) return `M${x + sx * arm},${y} L${x},${y} L${x},${y + sy * arm}`;
    return handle === "n" || handle === "s" ? `M${x - arm},${y} L${x + arm},${y}` : `M${x},${y - arm} L${x},${y + arm}`;
  };
  return (
    <svg class="overlay crop" data-testid="crop-overlay" data-enabled={frame.enabled ? "true" : "false"}>
      <rect class="crop-body" data-testid="crop-body" x={x0} y={y0} width={w} height={h} />
      {editor.cropGrid && (
        <g class="crop-grid" data-testid="crop-grid">
          {[1, 2].map((i) => (
            <Fragment key={i}>
              <line x1={x0 + (w * i) / 3} y1={y0} x2={x0 + (w * i) / 3} y2={y1} />
              <line x1={x0} y1={y0 + (h * i) / 3} x2={x1} y2={y0 + (h * i) / 3} />
            </Fragment>
          ))}
        </g>
      )}
      <rect class={`crop-outline${frame.enabled ? "" : " off"}`} x={x0} y={y0} width={w} height={h} />
      {CROP_HANDLES.map((handle) => {
        const [x, y] = at(handle);
        return (
          <g key={handle}>
            <path class="crop-mark" d={mark(handle)} />
            {/* What's grabbed: a square around the mark, invisible. */}
            <rect
              class="crop-grip"
              data-crop-handle={handle}
              data-testid={`crop-handle-${handle}`}
              x={x - CROP_GRIP / 2}
              y={y - CROP_GRIP / 2}
              width={CROP_GRIP}
              height={CROP_GRIP}
              style={{ cursor: CROP_CURSORS[handle] }}
            />
          </g>
        );
      })}
    </svg>
  );
}

function TransformOverlay({ editor }: { editor: Editor }) {
  const layer = editor.selectedLayer;
  if (!layer) return null;
  const view = editor.view;
  const m = layerToDoc(layer.transform, layer.width, layer.height);
  const toScreen = (lx: number, ly: number) => docToScreen(view, ...apply(m, lx, ly));

  const corners = [toScreen(0, 0), toScreen(layer.width, 0), toScreen(layer.width, layer.height), toScreen(0, layer.height)];
  const center = toScreen(layer.width / 2, layer.height / 2);
  const top = toScreen(layer.width / 2, 0);
  let nx = top[0] - center[0];
  let ny = top[1] - center[1];
  const len = Math.hypot(nx, ny);
  if (len < 1e-6) [nx, ny] = [0, -1];
  else [nx, ny] = [nx / len, ny / len];
  const rot = [top[0] + nx * ROTATE_OFFSET, top[1] + ny * ROTATE_OFFSET];

  return (
    <svg class="overlay" data-testid="transform-overlay">
      <polygon class="outline" points={corners.map((p) => p.join(",")).join(" ")} />
      <line class="outline" x1={top[0]} y1={top[1]} x2={rot[0]} y2={rot[1]} />
      {SCALE_HANDLES.filter((h) => !(isTextLayer(layer) && (h === "n" || h === "s"))).map((h) => {
        const [x, y] = toScreen(...handleLocal(h, layer.width, layer.height));
        return (
          <rect
            key={h}
            class="handle"
            data-handle={h}
            data-testid={`handle-${h}`}
            x={x - 5}
            y={y - 5}
            width="10"
            height="10"
            style={{ cursor: CURSORS[h] }}
          />
        );
      })}
      <circle class="handle rotate" data-handle="rotate" data-testid="handle-rotate" cx={rot[0]} cy={rot[1]} r="6" />
    </svg>
  );
}

/**
 * The text being edited: a text box laid exactly over the layer, at its size, rotation
 * and font, so the caret and selection sit on the drawn text. Its own text is invisible;
 * what shows is the layer, redrawn on every keystroke.
 */
function TextBox({ editor }: { editor: Editor }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const session = editor.text.session!;
  const { layer, layout } = session;

  // Focus straight away (before paint), so no keystroke typed right after the click is lost.
  useLayoutEffect(() => {
    const el = ref.current!;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  // The box is resized after each keystroke; never let it scroll its own text.
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) {
      el.scrollTop = 0;
      el.scrollLeft = 0;
    }
  });

  const view = editor.view;
  const z = view.zoom;
  const m = layerToDoc(layer.transform, layer.width, layer.height);
  const toScreen = (lx: number, ly: number) => docToScreen(view, ...apply(m, lx, ly));
  const corners = [toScreen(0, 0), toScreen(layer.width, 0), toScreen(layer.width, layer.height), toScreen(0, layer.height)];
  const { style } = layer;
  return (
    <>
      <svg class="overlay" data-testid="text-frame">
        <polygon class="text-frame" points={corners.map((p) => p.join(",")).join(" ")} />
      </svg>
      <textarea
        ref={ref}
        class="text-editor"
        data-text-editor=""
        data-testid="text-editor"
        spellcheck={false}
        aria-label="Text"
        value={layer.text}
        style={{
          width: `${layout.width}px`,
          height: `${layout.height}px`,
          padding: `${layout.padTop}px ${layout.pad}px ${layout.padBottom}px`,
          font: cssFont(editor.text.drawnFont(style), style.size),
          lineHeight: `${layout.lineHeight}px`,
          textAlign: style.align,
          whiteSpace: layer.boxWidth === undefined && layer.maxWidth === undefined ? "pre" : "pre-wrap",
          transform: `matrix(${z * m[0]}, ${z * m[3]}, ${z * m[1]}, ${z * m[4]}, ${z * m[2] + view.offsetX}, ${z * m[5] + view.offsetY})`,
        }}
        maxLength={MAX_TEXT_LENGTH}
        onInput={(e) => editor.text.input(e.currentTarget.value)}
        onPaste={(e) => {
          // A paste that would go past the limit is refused whole, not cut short (#76).
          const el = e.currentTarget;
          const pasted = e.clipboardData?.getData("text/plain") ?? "";
          if (!pasteFits(el.value, el.selectionStart, el.selectionEnd, pasted)) {
            e.preventDefault();
            editor.text.refusePaste(pasted.replace(/\r\n?/g, "\n").length);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
            e.preventDefault();
            editor.text.end();
          }
        }}
      />
    </>
  );
}

/** The cut-out's shapes and points, and the shape being drawn with a line to the cursor. */
function ScissorsOverlay({ editor }: { editor: Editor }) {
  const layer = editor.selectedLayer;
  if (!layer) return null;
  const tool = editor.scissors;
  const draft = tool.draft?.layerId === layer.id ? tool.draft : null;
  const toScreen = (q: Point) => tool.toScreen(layer, q);
  const join = (pts: readonly Point[]) => pts.map((q) => toScreen(q).join(",")).join(" ");
  const frame = [
    { x: 0, y: 0 },
    { x: layer.width, y: 0 },
    { x: layer.width, y: layer.height },
    { x: 0, y: layer.height },
  ];
  const regions = layer.cutout?.regions ?? [];
  const cursor = tool.cursor;
  const last = draft?.points.at(-1);
  const first = draft?.points[0];

  return (
    <svg class="overlay" data-testid="scissors-overlay">
      <polygon class="layer-frame" points={join(frame)} />
      {regions.map((r, i) => (
        <g key={i} data-testid="cut-region" data-mode={r.mode}>
          <polygon class="cut" points={join(r.points)} />
          <polygon class={`cut-dash ${r.mode}`} points={join(r.points)} />
        </g>
      ))}
      {!draft &&
        regions.map((r, ri) =>
          r.points.map((q, i) => {
            const [x, y] = toScreen(q);
            return <rect key={`${ri}-${i}`} class="cut-point" data-testid="cut-point" x={x - 3.5} y={y - 3.5} width="7" height="7" />;
          }),
        )}
      {draft && (
        <g data-testid="draft" data-points={draft.points.length} data-mode={draft.mode}>
          <polyline class="draft" points={join(draft.points)} />
          {last && cursor && <line class="rubber" x1={toScreen(last)[0]} y1={toScreen(last)[1]} x2={cursor[0]} y2={cursor[1]} />}
          {first && (
            <circle
              class={`first${tool.nearFirst ? " near" : ""}`}
              data-testid="draft-first"
              data-near={tool.nearFirst ? "true" : "false"}
              cx={toScreen(first)[0]}
              cy={toScreen(first)[1]}
              r={tool.nearFirst ? 7 : 4.5}
            />
          )}
        </g>
      )}
    </svg>
  );
}

function scissorsHint(editor: Editor): string {
  const layer = editor.selectedLayer;
  if (!layer) return "Click a layer to cut it out";
  if (editor.scissors.draft) {
    return "Click the first point, double-click or press Enter to close · Backspace removes a point · Esc cancels";
  }
  if (layer.cutout) return "Drag a point to move it, or an edge to add one · New shape: Shift adds, Alt cuts a hole";
  return "Click around what to keep, or hold and drag to draw";
}

/** The brush outline under the pointer, at the brush's size on screen. */
function BrushOverlay({ editor }: { editor: Editor }) {
  const cursor = editor.brush.cursor;
  if (!cursor || isEmpty(editor.doc)) return null;
  const settings = editor.tool === "eraser" ? editor.eraserSettings : editor.brushSettings;
  const r = Math.max(1, (settings.size / 2) * editor.view.zoom);
  return (
    <svg class="overlay" data-testid="brush-overlay">
      <circle class="brush-outline-dark" cx={cursor[0]} cy={cursor[1]} r={r} />
      <circle class="brush-outline" data-testid="brush-outline" cx={cursor[0]} cy={cursor[1]} r={r} />
    </svg>
  );
}
