# Code tour 2: M3b (Brush, Eraser, Eyedropper) and M4 (Adjustments and filters)

Covers PR #34 (M3b, with the Files panel fix #30) and PR #36 (M4). It assumes you have read
[`CODE-MAP.md`](../CODE-MAP.md), which the first review covered. Each area below has a
reading order, what the code does, why it was built that way, and **where I'm least sure**.
That last part is the best place to ask questions.

Tick one box per area in `qa/pending/code-review-m3b-m4.md` once you have read it.

M3b is the biggest change since the first review, because it is the first time pixels
change after import. Before M3b every image was read-only. Most of M3b's complexity comes
from that one change. M4 is smaller and mostly shader math.

---

## 1. Pixels that change: `PaintImage`

**Read:** [`src/render/paint-image.ts`](../../src/render/paint-image.ts), top to bottom (about 200 lines).

A `PaintImage` holds pixels the brush or eraser can change: 4 channels (premultiplied RGBA)
for a painted layer, or 1 channel for an eraser mask edit. It is stored in the same
`ImageStore` as imported bitmaps, under an `ImageId`, so the document still only holds ids.

The idea to grasp: **the GPU copy is the real one while painting, and the CPU copy lags
behind.** The brush draws straight into a GPU texture. Reading a whole 4K image back from
the GPU takes tens of milliseconds, too long to do on every stroke. So the CPU copy is cut
into 256 × 256 **tiles**, and each tile has a "stale" flag:

- `markStale(rect)`: the GPU changed these tiles; the CPU copy there is out of date.
- `staleTiles(rect)` / `fillTile(tile, pixels)`: the compositor reads stale tiles back
  (`Compositor.syncTiles`) only when something needs the CPU copy: undo, crop, hit tests.
  While the app is idle it also reads a few tiles per frame (`Editor.scheduleSync`).
- `readRect` / `writeRect` throw if a tile is still stale (`assertFresh`). That catches
  reading out-of-date pixels as a crash in tests instead of as wrong pixels.
- `fill`: an image that is one flat value (a new transparent Paint layer, a neutral mask)
  is cleared on the GPU instead of uploaded.
- `revision` (added in M4): goes up whenever the pixels change, so the JPEG cache knows when
  to redo.

**Least sure:** the CPU copy of a 4K image is 64 MB even if you only paint a corner. A
tiled or sparse store would save memory, but it would make every reader more complicated.
I kept it simple.

## 2. The GPU brush

**Read:** [`src/tools/stroke-path.ts`](../../src/tools/stroke-path.ts), then
[`src/render/brush-reference.ts`](../../src/render/brush-reference.ts), then
[`src/render/brush.ts`](../../src/render/brush.ts) (`begin`, `dabs`, `end`, `cancel`).

- `StrokePath` turns mouse samples into **dabs** (stamps of a round brush) spaced 10% of the
  brush diameter apart. It smooths the path with quadratic curves through the midpoints of
  the samples, so a fast scribble with few samples still looks round instead of jagged.
- `brush-reference.ts` is the CPU version of one dab: how much it covers each pixel, given
  hardness. Read it before the shader; it's the same math in a loop.
- `BrushRenderer` keeps two extra GPU buffers per stroke:
  1. a **coverage** buffer (1 channel). Each dab writes into it with `MAX` blending, so where
     dabs overlap, coverage is the maximum and not the sum. That's why a 50%-opacity stroke
     that crosses itself doesn't get darker at the crossing.
  2. a **base** copy of the image from when the stroke began.

  After each batch of dabs, the image is redrawn as `base × (1 − a) + paint × a`, where
  `a = coverage × opacity`, only inside the rectangle the new dabs touched (`gl.scissor`).
  `cancel()` copies the base back. `readBase()` gives undo the "before" pixels.
- Dabs are round in **canvas** pixels but drawn into the **layer's** pixels (the `toDoc`
  matrix), so a stroke on a scaled or rotated layer still looks round on screen.

**Least sure:** two full-size buffers (coverage and base) are allocated per stroke target
size and kept between strokes. On a 4K layer that is about 80 MB of GPU memory while the
brush is in use. Fine on a desktop GPU; tight on old integrated graphics.

## 3. `Painter`: who gets painted, and undo

**Read:** [`src/app/painting.ts`](../../src/app/painting.ts): `begin`, `end`, `swap`, then
`ownsPaintImage`, `freshImage`, `previewFor`, `abandon`.

This is the most important file in M3b. `begin()` decides which pixels a stroke changes:

- **No layer selected, Brush:** make a transparent "Paint" layer the size of the canvas.
- **Painting a layer whose image is shared** (it came from a file, or a duplicate shows the
  same image): first make a copy on the GPU (`freshImage` → `Compositor.copyImage`) and
  point the layer at the copy. This is **copy-on-write**: painting never changes the file
  or another layer. `ownsPaintImage` decides whether a copy is needed.
- **Eraser:** the same, but for the layer's 1-channel mask edit (`layer.maskId`), made
  neutral (value 128) the first time.

Each of these preparations is a command (`prep`), committed together with the stroke when
it ends, so one Ctrl+Z undoes both the paint and the copy. Until then the editor shows a
*preview* document that already points at the copy.

`end()` builds the undo step. It reads the "before" pixels of only the rectangle the stroke
touched (from the brush's base copy) and wraps them in a `pixelPatchCommand`. If the stroke
painted on a fresh copy, no patch is needed: undoing the `prep` points the layer back at the
untouched original.

`swap()` is how undo and redo write pixels: it writes the saved rectangle into the CPU and
GPU copies and returns what was there, which becomes the saved rectangle for the next
redo. So a step only ever holds **one** copy of its rectangle.

`previewFor` handles the document changing mid-stroke (an import finishing).
`abandon` handles losing the graphics context mid-stroke.

**Least sure:** `begin()` is long, with three branches that each set five variables. It's
the most likely place for a future bug. If you find it hard to follow, say so: splitting it
into one function per branch is the obvious refactor.

## 4. Undo memory: `History` and pixel commands

**Read:** [`src/commands/history.ts`](../../src/commands/history.ts) (`Command`'s new fields,
`execute`, `trim`), then [`src/commands/paint-commands.ts`](../../src/commands/paint-commands.ts).

Commands gained two optional fields:

- `cost`: bytes the step holds (a stroke's saved rectangle). `trim()` drops the oldest
  steps once they add up to more than 512 MB (`UNDO_BYTE_BUDGET`), on top of the old
  200-step limit. Before M3b undo held only documents, which are tiny.
- `releasesOnDrop`: images nobody can use any more once this step falls off the bottom of
  the stack (see area 6).

`pixelPatchCommand` changes pixels *outside* the document, through the `swap` callback, and
returns a shallow copy of the document (`{ ...doc }`) only so the renderer notices
something changed. It's the first command with a side effect outside the document; area 6
adds the second.

**Least sure:** 512 MB is a guess. It is per editor, on top of the images themselves.

## 5. The Eraser in the compositor, and hit testing

**Read:** in [`src/render/compositor.ts`](../../src/render/compositor.ts), `LAYER_FS` (the
`u_hasEdit` lines) and `drawLayer`; then `hitTest` and `maskEditAt` in
[`src/app/editor.ts`](../../src/app/editor.ts) and `pointInLayer` in
[`src/tools/transform-math.ts`](../../src/tools/transform-math.ts).

The Eraser doesn't remove pixels. It paints into a per-layer mask edit where 128 means "no
change", 0 means "hide" and 255 means "show". The shader adds `(value − 128) / 127` to the
Scissors cut-out mask and clamps it. That's why:

- erasing works on layers with or without a cut-out,
- Alt-erasing can bring back pixels the Scissors cut away,
- the Scissors points still edit the cut-out afterwards: the two masks stay separate.

Clicking with the Move tool now goes *through* erased pixels, as it already did through
cut-away ones: hit testing reads the mask edit through `maskEditAt`, which reads back one
tile from the GPU if that tile is stale.

## 6. Removing a file removes its layers (#30)

**Read:** [`src/commands/file-commands.ts`](../../src/commands/file-commands.ts), then
`removeFile` in `editor.ts` and `insert` in [`src/app/files.ts`](../../src/app/files.ts).

Layers now remember the file they were placed from (`layer.fileId`), so a painted or cropped
layer still counts as "from that file". `removeFileCommand` removes the file and all its
layers as one step. It changes the Files list (which isn't part of the document) through a
small `FileShelf` interface: the second command with a side effect outside the document.

The file's pixels must stay in memory while undo could bring it back, and be freed once it
can't. That is what `releasesOnDrop` is for: when the step drops off the bottom of the undo
stack, `trim()` frees the pixels, unless something else still uses them.

**Least sure:** if you undo the removal, then do something else, the step goes to the redo
stack and is discarded. That path frees pixels through `introduces`, a different route from
`releasesOnDrop`. Both are unit-tested, but the two routes are easy to confuse.

## 7. Tools and UI glue for the brush

**Read quickly:** [`src/tools/brush-tool.ts`](../../src/tools/brush-tool.ts),
`BrushOptions` in [`src/ui/Toolbar.tsx`](../../src/ui/Toolbar.tsx), `BrushOverlay` in
[`src/ui/CanvasView.tsx`](../../src/ui/CanvasView.tsx), and the brush parts of
[`src/app/canvas-input.ts`](../../src/app/canvas-input.ts) and
[`src/app/shortcuts.ts`](../../src/app/shortcuts.ts).

`BrushTool` is a small state machine, like the other tools. One tool serves Brush, Eraser and
Eyedropper; Alt switches to picking or restoring. `canvas-input.ts` passes it the
browser's *coalesced* pointer events (all the samples between two frames, not just the last
one), which is what keeps fast strokes smooth. Shortcuts: `[` and `]` change the size, and
tool keys are ignored while a mouse button is held.

**Changed since M3b:**
- **#43 (UI polish):** `BrushOptions` now builds each setting from a small `BrushField`. Its
  number is a `ValueField` ([`src/ui/ValueField.tsx`](../../src/ui/ValueField.tsx)) that
  you can click to type a value. Brush settings have no undo, so typing just sets them. The
  "Pick colour" / "Restoring" badge reads `editor.altHeld`, which `shortcuts.ts` tracks from
  key and pointer events (cleared on window blur, AltGr ignored).
- **#47 (focus fix):** `usesPlainKey` in `canvas-input.ts` now gives a focused slider,
  checkbox or dropdown only the keys it uses (arrows, Space, Enter, Home/End, Page Up/Down,
  Delete/Backspace), so tool keys and `[ ]` keep working after you use a slider. A press on
  anything that can't take focus calls `releaseFocus`.

## 8. Adjustments and filters: data and shader

**Read:** [`src/model/adjust.ts`](../../src/model/adjust.ts), then
[`src/render/adjust.ts`](../../src/render/adjust.ts) (`adjustPixel` first, then
`ADJUST_GLSL`), then `setFilters` and the start of `LAYER_FS` in `compositor.ts`, then the
`adjusting` part of [`src/render/reference.ts`](../../src/render/reference.ts).

Adjustments and filters are just numbers on the layer (`layer.adjust`, `layer.filters`).
They never change pixels: the layer shader applies them as it samples the layer, so they are
free to change, undo is cheap, and duplicates and export get them automatically.

The order, the same in TypeScript and GLSL:
1. deep-fry sharpening, from the four neighbouring pixels,
2. brightness, contrast, hue rotation, saturation (0 for black & white),
3. the rest of deep-fry: more contrast and saturation, a warm cast, and noise,
4. posterize.

The colour is unpremultiplied before these steps and premultiplied again after, so a
half-transparent edge isn't darkened. The noise is a hash of the *layer* pixel position
(`pixelNoise`), so the grain moves with the layer instead of crawling over it as you drag.
Layers without adjustments skip all of this (`u_hasAdjust`), so they draw exactly as before.

**Least sure:**
- The strengths (contrast up to 4×, deep-fry's ×2.5 saturation, the warm-cast amounts) were
  chosen by eye on test images. They are easy to tune in `adjust.ts` after QA.
- Deep-fry's sharpening is one layer pixel wide. On a layer scaled up a lot, it looks
  softer than on a 1:1 layer.

## 9. JPEG-ify ("needs more JPEG")

**Read:** [`src/app/jpeg.ts`](../../src/app/jpeg.ts) (`lookup`, `sweep`, `pump`, `encode`),
then [`src/app/jpeg-encode.ts`](../../src/app/jpeg-encode.ts) and
[`src/app/jpeg-worker.ts`](../../src/app/jpeg-worker.ts), then `readImage` in `compositor.ts`.

A shader can't make JPEG artifacts, so this is the one filter that makes new pixels. Here's
how it works:

- While drawing, the compositor asks `JpegFilter.lookup(layer)` for a JPEG version of the
  layer. If none is ready, it starts one and returns the nearest finished amount for the
  same pixels, or nothing, in which case the layer draws without JPEG for a moment.
- `pump()` runs one job at a time, newest request first, so dragging the slider doesn't
  queue up every value it passed. `sweep()` (after each frame) frees JPEGs no layer used.
- The job reads the layer's pixels back from the GPU (`readImage`), sends them to a worker
  which encodes them with the browser's own JPEG encoder 1–5 times at low quality, and gets
  back a decoded bitmap. The worker keeps the last pixels it was sent, so a slider drag
  reads them back once.
- The shader takes the colour from the JPEG and the alpha from the layer, so transparent
  stickers keep clean edges.
- Where a worker can't draw (older Linux WebKitGTK), the same code runs on the main thread.

**Least sure:**
- **Fixed in PR #38**, after `/code-review`: strokes on a JPEG layer used to stay hidden
  until mouse-up (the old JPEG kept showing, because the image's `revision` only changes
  when a stroke ends). `lookup` now returns nothing while that layer's own image is being
  painted (`busy(imageId)`). The same PR made `readImage` asynchronous (a pixel buffer and
  a fence, polled between frames), added a 30 s timeout per worker job, and retries
  read-backs that fail during a graphics reset.
- The main-thread fallback (no worker) still prepares the canvas on the main thread, which
  can take a frame or two on a 4K layer. Only older Linux WebKitGTK uses it.
- `jpeg.ts` has the most hand-written state in M4 (five maps and sets). If any area deserves
  questions, it's this one.

## 10. The Properties panel

**Read:** `Slider`, `AdjustControls` and `FilterControls` in
[`src/ui/LayersPanel.tsx`](../../src/ui/LayersPanel.tsx).

Each slider follows the Opacity slider's pattern: `onPointerDown` breaks undo coalescing
(so each drag is its own step), `onInput` previews, and `onChange` commits with a coalescing
key (so a run of arrow-key presses is one step). The one-click **Deep fry** button sets Fry
to 100% and JPEG to at least 40%. Filters that are all off are stored as no filters
(`undefined`), so Reset and "slid everything back to zero" look the same to the renderer.

**Changed since M4 (#43):** Opacity now uses the same `Slider` as everything else, and each
slider's number is a `ValueField`: click it to type a value. `onPreview` shows ↑/↓ steps
without committing, `onCommit` breaks coalescing and commits one undo step, and leaving the
value unchanged commits nothing.

---

## Not covered

Tests (`tests/unit/brush.test.ts`, `paint-commands.test.ts`, `adjust.test.ts`,
`tests/e2e/brush.spec.ts`, `adjust.spec.ts`) follow the patterns from the first review:
pixel math gets a CPU reference, and the GPU is compared with it. Read them if an area above
is unclear; they show each function with small inputs.
