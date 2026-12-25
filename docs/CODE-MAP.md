# Code map: a reading guide

A guided route through Make-A-Meme's code for someone who knows JavaScript. It says what
to read, in what order, and what to look for. [`ARCHITECTURE.md`](ARCHITECTURE.md) is the
reference for how the parts fit; this is the route through them.

Written at 0.2.0 (milestones M0–M3: layers, the GPU renderer, Scissors, the tool bar),
about 4,500 lines of TypeScript. Later code tours build on it, so update it when a folder's
role changes.

## Before you start: TypeScript for a JavaScript reader

TypeScript is JavaScript with type labels. Delete the labels and what's left is plain JS.

```ts
// TypeScript                                      // what it means in JavaScript
function clampOpacity(v: number): number { ... }   // function clampOpacity(v) { ... }
interface Point { readonly x: number; readonly y: number }  // just a description: { x, y }
type CutMode = "add" | "subtract";                 // a string that is one of these two
cutout?: Cutout                                    // an optional property
layers[i]!                                         // "trust me, this isn't undefined"
import type { Doc } from "./document";             // imports a type only; gone at runtime
```

- `interface` and `type` only describe shapes. They produce no code. Read them as
  documentation that the compiler checks.
- `readonly` means "don't change this". The document is never mutated; it's copied with
  changes, using spreads like `{ ...doc, layers }`.
- Files ending in `.tsx` are TypeScript plus JSX, as in React. The UI uses
  [Preact](https://preactjs.com/), which has React's API in a smaller package.
- Strings tagged `/* glsl */` hold **shaders**: small programs the GPU runs once per pixel,
  in GLSL, a C-like language. They're only in `src/render/`.

## The one idea that explains the whole app

```
you press, drag, type ─▶ a tool ─▶ a command ─▶ history ─▶ a new document ─▶ the renderer draws it
                                                   │
                                     undo/redo ────┘
```

1. The **document** (`Doc`) is plain data: a canvas size and a list of layers. It's
   immutable, so every change makes a new copy.
2. The only way to change it is a **command**: an object with `apply(doc)` and
   `revert(doc)`. That's what makes every action undoable.
3. **Tools** turn mouse and keyboard events into commands. While you drag, they show a
   **preview** document; on release, they commit one command, so a drag is one undo step.
4. The **renderer** draws whatever document it's given, on the GPU. The screen and, later,
   export and copy all use the same code, so what you see is what you get.

Keep this loop in mind and every folder below is one part of it.

## Reading order

| # | Folder | Lines | Difficulty | What it is |
|---|---|---|---|---|
| 1 | `src/model/` | 360 | Easy | The document data and its geometry |
| 2 | `src/commands/` | 330 | Easy | Undo and redo |
| 3 | `src/tools/` | 530 | Medium | Move and Scissors: events in, commands out |
| 4 | `src/ui/` | 730 | Easy if you know React | The tool bar, panels and status bar |
| 5 | `src/app/` | 1,230 | Medium, large | The Editor that ties it all together |
| 6 | `src/render/` | 1,210 | Hard | WebGL: drawing layers, masks and blending |
| 7 | `src/platform/`, `src-tauri/` | 60 | Easy | Window title, file picker, the Rust starter |

Steps 1–2 take about an hour and give you the foundation. Steps 3–5 are the bulk of the app.
Step 6 is optional on a first pass.

### 1. `src/model/`: the document

Start with **[`document.ts`](../src/model/document.ts)**. The two types at its core are
`Doc` (width, height, layers listed bottom to top) and `ImageLayer` (id, name, visibility,
opacity, blend mode, transform, and an optional cut-out). Then read the functions under
them: `insertLayer`, `removeLayer`, `moveLayer`, `updateLayer`. Each takes a document and
returns a new one. Look at how `updateLayer` copies only the layer list and the changed
layer; the other layers stay the *same objects*. The renderer uses that to tell what
changed.

**Notice:** pixels are not in the document. A layer has an `imageId`, and the pixels live in
an `ImageStore` (`src/app/images.ts`). That keeps the document small, so copying it on every
change is cheap.

Next, **[`transform.ts`](../src/model/transform.ts)**. A layer's position is `{ x, y,
scaleX, scaleY, rotation }`, with `(x, y)` the layer's centre. `layerToDoc` turns that into a
2×3 matrix, and `invert` gives the reverse mapping (document to layer). Skim the matrix math;
what matters is that these two functions convert between "a pixel of the layer" and "a point
on the canvas".

Then **[`cutout.ts`](../src/model/cutout.ts)**. A Scissors cut-out is a list of polygons
(`regions`), each marked `"add"` or `"subtract"`, plus `feather` and `invert`. The points are
in the *layer's* own pixel coordinates, so the cut-out moves and rotates with the layer. Read
`newCutout`, `addRegion`, `movePoint`, `insertPoint` and `isKept`. You can skim `winding` and
`simplify`, which are classic geometry algorithms.

Last, **[`adjust.ts`](../src/model/adjust.ts)**: a layer's colour adjustments (brightness,
contrast, saturation, hue, black & white) and filters (deep-fry, JPEG, posterize) are just
numbers on the layer. They never touch its pixels; the renderer applies them as it draws.

**[`text.ts`](../src/model/text.ts)** is for text layers (`TextLayer` in `document.ts`): a
`TextStyle` (font, size, colours, outline width, alignment) and `layoutText`, which breaks
text into lines that wrap at spaces to a box. Measuring text needs the browser, so layout is
given a `measure` function; the tests pass a fake one. A text layer also stores the image its
text was last drawn into, so to the rest of the app it is just another picture.

**[`crop.ts`](../src/model/crop.ts)** is the crop frame (#102): a rectangle on the document
(`Doc.crop`) that only decides what Copy and Save take (`outputRect`). It can reach past the
canvas, and it never changes a layer (ADR 9). `dragCropHandle` is the handle math, and
`viewRegion` works out how much of the document the screen draws, so layers hanging off the
canvas show too.

**[`project.ts`](../src/model/project.ts)** is the `.meme` project format (M8, ADR 10): the
document written out as `project.json` and read back, with defaults for missing settings,
unknown settings kept, and a format number with upgrade steps.

**Tests to read alongside:** `tests/unit/transform.test.ts`, `tests/unit/cutout.test.ts`, `tests/unit/text.test.ts`, `tests/unit/crop.test.ts` and `tests/unit/project.test.ts`
show each function with small examples.

### 2. `src/commands/`: undo and redo

**[`history.ts`](../src/commands/history.ts)** is the heart of the app's safety. Read the
`Command` interface first (label, `apply`, `revert`), then the `History` class:

- `execute(cmd)` applies a command and pushes it on the undo stack. Any redo steps are
  dropped, since a new edit branches off.
- `undo()` pops a command, calls `revert`, and pushes it on the redo stack. `redo()` does
  the reverse.
- **Coalescing:** `execute(cmd, coalesceKey)` merges a command into the previous step when
  the keys match. That's how holding an arrow key to nudge a layer becomes one undo step,
  not fifty.
- **Releasing images:** when a step runs, History notes which images it took out of the
  document and which it brought in: undo and redo need them, so they stay alive while the
  step is on a stack. When nothing reachable by undo or redo uses an image any more,
  `onRelease` lets the app free its memory. `reachableImages()` is History's part of the
  app's list of image holders (`Editor.imageHolders()`), which the leak check in every e2e
  test compares with the image store (#73, `tests/e2e/helpers/test.ts`).

Then **[`layer-commands.ts`](../src/commands/layer-commands.ts)**. Look at
`updateLayerCommand`: when applied, it saves the layer's *previous* values for the
properties it changes, and `revert` puts them back. Most commands follow this pattern.
**[`cutout-commands.ts`](../src/commands/cutout-commands.ts)** has "Crop to cut-out": it
swaps in a cropped image, then moves the layer's centre and cut-out points so nothing
visibly shifts. **[`paint-commands.ts`](../src/commands/paint-commands.ts)** is the one place
where a command writes pixels: `pixelPatchCommand` keeps the rectangle a brush stroke
touched, before and after, and writes one or the other on undo and redo.
**[`file-commands.ts`](../src/commands/file-commands.ts)** removes a file from the Files
panel together with the layers placed from it, as one step.
**[`canvas-commands.ts`](../src/commands/canvas-commands.ts)** is New canvas (Ctrl+N): it
swaps the whole document for one blank image layer and keeps the old one for undo. The size
presets and the blank pixels are in [`src/model/new-canvas.ts`](../src/model/new-canvas.ts).
`setCropCommand`, in the same file, moves, resizes or turns the crop frame on and off.

**Tests:** `tests/unit/commands.test.ts` and `new-canvas.test.ts`.

### 3. `src/tools/`: from mouse to command

**[`move-tool.ts`](../src/tools/move-tool.ts)** (90 lines) is the clearest example of a tool,
so read it first:

- `pointerDown`: work out whether you grabbed a handle (scale or rotate) or a layer, and
  remember where the drag started.
- `pointerMove`: compute the new transform and call `editor.previewLayer(...)`. Nothing is
  committed yet.
- `pointerUp`: if anything changed, call `editor.updateLayer(...)` once, which commits one
  command; otherwise cancel the preview.

**[`transform-math.ts`](../src/tools/transform-math.ts)** holds the geometry the Move tool
uses: hit-testing (which layer is under the mouse), scaling from a corner handle, rotation
with 15° snapping, and flipping.

**[`scissors-tool.ts`](../src/tools/scissors-tool.ts)** (300 lines) is the same pattern with
more states. The comment at the top lists every gesture. Follow a **draft** (the shape you're
drawing) through `pointerDown` (add a point, or start freehand), `pointerMove`, `key` (Enter,
Backspace, Escape) and `close()`. `close()` builds the new cut-out (replace, add with Shift,
or subtract with Alt) and commits it with `editor.updateLayer`. The second half handles
editing an existing cut-out: dragging a point, or adding one on an edge.

**[`crop-tool.ts`](../src/tools/crop-tool.ts)** is the Move tool's pattern for the crop
frame: drag a handle to resize it or inside it to move it, a preview while dragging, one
`editor.setCrop(...)` on release.

**[`brush-tool.ts`](../src/tools/brush-tool.ts)** serves the Brush, Eraser and Eyedropper.
It feeds pointer positions to **[`stroke-path.ts`](../src/tools/stroke-path.ts)**, which
smooths the path and spaces dabs evenly along it, and hands the dabs to the editor.

**Tests:** `tests/unit/transform-math.test.ts` and `brush.test.ts`. For Scissors, the readable tests are the
Playwright ones in `tests/e2e/scissors.spec.ts`. Each test is a script of clicks and what
should happen.

### 4. `src/ui/`: what you see

Plain Preact components. Start at **[`App.tsx`](../src/ui/App.tsx)** for the layout, then
read the parts it includes: [`Toolbar.tsx`](../src/ui/Toolbar.tsx),
[`FilesPanel.tsx`](../src/ui/FilesPanel.tsx), [`LayersPanel.tsx`](../src/ui/LayersPanel.tsx),
[`StatusBar.tsx`](../src/ui/StatusBar.tsx), [`ShortcutSheet.tsx`](../src/ui/ShortcutSheet.tsx)
(the ? / F1 list, built from `SHORTCUTS` and `TOOLS` so it can't drift) and
[`CanvasView.tsx`](../src/ui/CanvasView.tsx), which holds the canvas and the overlay for
handles and Scissors points.

**Notice:**
- Components **read** editor state (`editor.doc`, `editor.selectedLayer`, `editor.tool`) and
  **call** editor methods (`editor.deleteLayer()`, `editor.setTool("scissors")`). They never
  change the document themselves, and never touch pixels.
- [`use-editor.ts`](../src/ui/use-editor.ts) is the glue: a hook that re-renders a component
  whenever the editor says something changed, batched so a burst of changes renders once.
- `data-testid="..."` attributes are there so Playwright tests can find elements.
- `src/styles.css` is all the styling: one plain CSS file.

### 5. `src/app/`: the Editor

**[`editor.ts`](../src/app/editor.ts)** is the biggest file (530 lines) and the hub. Don't
read it top to bottom; use its sections:

- **State getters** (`doc`, `displayDoc`, `selectedLayer`, `tool`, `view`): what the UI
  reads. `displayDoc` is the preview during a drag, and otherwise the real document.
- **History** (`commit`, `preview`, `cancelPreview`, `undo`, `redo`): the loop from the top
  of this guide, in code.
- **Actions** (`openFiles`, `placeFile`, `deleteLayer`, `duplicateLayer`, `nudgeSelected`,
  `flipSelected`, `setFeather`, `cropToCutout`, ...): what buttons and shortcuts call. Most
  are three lines: build a command, then `commit` it.
- **Rendering** (`requestRender`, `render`): batches redraws to one per screen frame, and
  only recomposites when the document object actually changed.

The rest of the folder:
- [`painting.ts`](../src/app/painting.ts): runs a brush or eraser stroke. It decides which
  pixels to paint (copying a file's image first, so the file never changes), drives the GPU
  brush, and turns the finished stroke into one undo step.
- [`frame-stats.ts`](../src/app/frame-stats.ts) and
  [`gpu-timer.ts`](../src/render/gpu-timer.ts): the frame timing Ctrl+Shift+F shows in the
  status bar (frames a second, and CPU and GPU time a frame), for checking the speed targets
  on a real PC. `npm run bench` ([`scripts/bench.ts`](../scripts/bench.ts)) measures the same
  in the browser build.
- [`text-editing.ts`](../src/app/text-editing.ts): creating and editing text. Each change
  draws the text (`src/render/text.ts`, with Canvas 2D) and shows it as a preview. An edit
  draws every version into one preview image (`ImageStore.replace`, #73), and finishing the
  edit commits one command that takes that image over: one new image per edit, not per
  keystroke. [`fonts.ts`](../src/app/fonts.ts) loads a
  font before text is drawn in it, and spots a font that isn't installed by measuring.
- [`jpeg.ts`](../src/app/jpeg.ts) with [`jpeg-encode.ts`](../src/app/jpeg-encode.ts) and
  [`jpeg-worker.ts`](../src/app/jpeg-worker.ts): "needs more JPEG". It re-encodes a layer's
  pixels as a bad JPEG in a background worker and keeps the result for the renderer.
- [`canvas-input.ts`](../src/app/canvas-input.ts): mouse wheel zoom, panning with Space or
  middle-drag, sending drags to the active tool, and files dropped on the canvas.
- [`shortcuts.ts`](../src/app/shortcuts.ts): every keyboard shortcut, in one place (a single key handler).
- [`import.ts`](../src/app/import.ts), [`images.ts`](../src/app/images.ts) and
  [`files.ts`](../src/app/files.ts): decoding opened files, the pixel store, and the Files
  panel's list.
- [`project-file.ts`](../src/app/project-file.ts) and [`project-io.ts`](../src/app/project-io.ts):
  the `.meme` zip and its PNGs (M8). The Editor's "projects" section saves, opens and tracks
  unsaved changes.
- [`layer-clipboard.ts`](../src/app/layer-clipboard.ts): how Ctrl+V knows the clipboard
  still holds the layer Ctrl+C copied (#119).
- [`app-info.ts`](../src/app/app-info.ts): the version in the title and status bar.
- [`test-hooks.ts`](../src/app/test-hooks.ts): a small API on `window` that Playwright uses
  to set up documents and read pixels. Not used by the app itself.

**Tests:** `tests/e2e/editor.spec.ts` and `import.spec.ts` show the Editor's behaviour from
the outside.

### 6. `src/render/`: drawing on the GPU (optional on a first pass)

This is where TypeScript drives WebGL. The flow is followable even if the shader math isn't.

- **[`compositor.ts`](../src/render/compositor.ts)** draws a document: for each visible layer,
  it runs one shader pass over the whole canvas. Each pass reads the result so far plus the
  layer's pixels, and writes the combined result into a second buffer. The two buffers swap
  each time ("ping-pong"). A layer that covers at most half the picture (a caption, a
  sticker) is drawn only inside its box instead ([`pass-rect.ts`](../src/render/pass-rect.ts)):
  the box is copied to the other buffer, and the pass is limited to it with the GPU's
  scissor test, so it costs its own size, not the whole canvas. The main shader, `LAYER_FS` near the top, does this per pixel:
  find where this canvas pixel lands in the layer (inverse transform), sample the layer,
  multiply by the cut-out mask and the opacity, then blend.
- **[`adjust.ts`](../src/render/adjust.ts)**: the colour adjustments and filters, again once
  in TypeScript (`adjustPixel`) and once in GLSL (`ADJUST_GLSL`), step for step.
- **[`blend.ts`](../src/render/blend.ts)**: the blend modes (normal, multiply, screen,
  overlay). The same formulas appear twice, once in TypeScript and once in GLSL, so tests
  can check one against the other.
- **[`mask.ts`](../src/render/mask.ts)** turns a cut-out's polygons into a grayscale mask
  image on the GPU, then blurs it for feathering. It draws into the layer's previous mask
  and keeps its scratch buffers, so a Scissors drag allocates nothing. [`mask-plan.ts`](../src/render/mask-plan.ts)
  works out the sizes beforehand.
- **[`brush.ts`](../src/render/brush.ts)** paints strokes into a layer's pixels on the GPU;
  [`paint-image.ts`](../src/render/paint-image.ts) is the CPU copy of those pixels, which
  undo reads from.
- **[`reference.ts`](../src/render/reference.ts)**,
  **[`mask-reference.ts`](../src/render/mask-reference.ts)** and
  **[`brush-reference.ts`](../src/render/brush-reference.ts)**: slow CPU versions of the same
  math in plain TypeScript. **These are the best way in.** They do exactly what the shaders
  do, in loops you can read, and the tests compare GPU output to them.
- [`viewport.ts`](../src/render/viewport.ts) draws the result on screen over the
  checkerboard. What export takes (the canvas, or the crop frame) is drawn as it is; the rest
  (layers off the canvas, what the frame crops out) is darkened over the surround.
  `composite()` can draw any rectangle of the document (`region`), past the canvas too: the
  screen asks for one that takes in layers hanging off, and export asks for the crop frame. [`view.ts`](../src/render/view.ts) handles zoom and pan math.
  [`gl.ts`](../src/render/gl.ts) holds WebGL helpers.

**Tests:** `tests/unit/blend.test.ts`, then `tests/e2e/compositor.spec.ts` and
`mask.spec.ts`, `brush.spec.ts` and `adjust.spec.ts`, which compare GPU and CPU results pixel by pixel.

### 7. Platform and Rust

- [`src/platform/`](../src/platform/) is the only code allowed to talk to Tauri: the window
  title, the file picker (a plain `<input type="file">`, so it works in a browser too),
  the clipboard ([`clipboard.ts`](../src/platform/clipboard.ts)), saving
  ([`save.ts`](../src/platform/save.ts)) and project files
  ([`project.ts`](../src/platform/project.ts): the Open dialog, saving over the project,
  the close request), each with a browser version. Keeping this layer thin is what lets Playwright test the whole app without
  Tauri.
- [`src-tauri/src/`](../src-tauri/src/): a little Rust that starts the app window, reads
  files dropped on Linux, lists the installed fonts (`list_fonts`, on a background
  thread; see docs/adr/0006), reads and writes the clipboard
  ([`clipboard.rs`](../src-tauri/src/clipboard.rs), with `arboard`) and shows the Save
  dialog and writes the file ([`save.rs`](../src-tauri/src/save.rs)), and does the same for
  projects ([`project.rs`](../src-tauri/src/project.rs)), writing only the project's own
  file. No image processing:
  the page encodes the file ([`export-encode.ts`](../src/app/export-encode.ts)).

## Two walk-throughs

Pick one and follow it through the files in a single sitting. This is the fastest way to see
how the pieces connect.

### Dragging a layer

1. `src/app/canvas-input.ts`: a `pointerdown` on the canvas goes to `moveTool.pointerDown`,
   converted to document coordinates.
2. `src/tools/move-tool.ts`: `pointerDown` hit-tests and selects the layer; each
   `pointerMove` calls `editor.previewLayer(id, { transform })`.
3. `src/app/editor.ts`: `previewLayer` builds a preview document with `updateLayer`
   (`src/model/document.ts`) and calls `requestRender`.
4. `editor.render()` sees a new `displayDoc` and asks the compositor
   (`src/render/compositor.ts`) to draw it. You see the layer move.
5. On `pointerup`, `moveTool.pointerUp` calls `editor.updateLayer(...)`, which commits
   `updateLayerCommand` (`src/commands/layer-commands.ts`) to `History.execute`
   (`src/commands/history.ts`). One undo step: "Move layer".
6. Ctrl+Z: `src/app/shortcuts.ts` calls `editor.undo()`, then `History.undo()` and
   `command.revert()`, and the previous document is drawn again.

### Cutting out a face with Scissors

1. Press **S**: `shortcuts.ts` calls `editor.setTool("scissors")`, and the tool bar
   highlights the button.
2. Each click: `canvas-input.ts` calls `editor.scissors.pointerDown`. In
   `scissors-tool.ts`, the point is converted into *layer* coordinates (`toLayer`) and added
   to the draft. `CanvasView.tsx` draws the draft's points and lines in the overlay.
3. Clicking the first point calls `close()`, which builds a `Cutout`
   (`src/model/cutout.ts`) and commits it with `editor.updateLayer(id, { cutout })`.
4. The compositor sees a new cut-out object on the layer, has `mask.ts` draw its mask once,
   and caches it. The layer shader multiplies the layer by the mask, and the outside disappears.

## How to review a change

- Start from the **PR description** and the **QA file**: what it claims to do.
- Read the **tests** in the PR before the code. They're the most precise statement of
  intent.
- Then read the code. Check that it follows the rules above: changes go through commands,
  the UI only calls Editor methods, `src/model/` has no DOM or GPU code, and only
  `src/platform/` uses Tauri. `CLAUDE.md` lists them.
- **Questions are the review.** "Why is this here?" and "what happens if...?" are the most
  useful comments you can leave on a PR. If something is hard to explain, it's often a sign
  it should be simpler.
