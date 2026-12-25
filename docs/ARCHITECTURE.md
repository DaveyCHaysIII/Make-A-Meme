# Architecture

For a guided route through the code, in reading order, see [`CODE-MAP.md`](CODE-MAP.md).

```
src/
  model/      Pure TS document: Document → Layer[] (ImageLayer | TextLayer later)
              Layer = { transform, opacity, blendMode, visible, cutout?, maskId?, fileId?,
              adjust?, filters? }. adjust.ts: colour adjustments and filters as plain data. A "Paint" layer is an ImageLayer whose image
              starts transparent.
              cutout.ts: scissors polygons and their geometry
  commands/   Every change is a Command { do, undo }. The history stack lives here.
  render/     WebGL2 compositor: one full-canvas pass per layer; one fragment shader applies
              transform, cut-out mask, adjustments and filters, opacity and blend mode. Viewport and
              export share it. mask.ts draws cut-out masks, brush.ts draws strokes.
              reference.ts, mask-reference.ts and brush-reference.ts are the CPU versions
              used by tests.
  tools/      Move, Scissors, Brush, Eraser, Text, Crop, Eyedropper. Pointer events in,
              commands out.
  ui/         Preact components: top tool bar, Files panel (left), Layers + properties
              (right), canvas with the transform overlay, status bar. They read Editor
              state and call Editor methods; they never touch pixels.
  app/        Editor (state + actions: history, files, selection, tool, view, preview),
              painting (runs strokes, makes their undo steps), canvas-input (wheel zoom,
              pan, routing drags to tools, drops), shortcuts.
  platform/   File, dialog, clipboard and save access. Browser APIs where they work in
              WebView2; Tauri calls added only when needed. clipboard.ts and save.ts have a
              browser version (async Clipboard API, a download) so Playwright tests them.
src-tauri/    Rust: OS integration only.
scripts/      Repo tooling (QA gates).
tests/unit    Vitest: model, commands, pixel math (CPU reference implementations).
tests/e2e     Playwright against the browser build, including golden images.
```

## Data flow

```
pointer/keyboard ─▶ tool ─▶ command ─▶ history.apply() ─▶ new Document ─▶ renderer
                                         │                                  ▲
                                         └── undo/redo ─────────────────────┘
```

- The document is immutable. A command returns a new document; unchanged layers keep their
  identity. The editor recomposites only when the document object changes, and image
  textures are uploaded once per image.
- Pixel data (decoded images, painted pixels, eraser mask edits) lives in an `ImageStore`
  (`src/app/images.ts`) keyed by id, outside the document, so the document stays small and
  cheap to copy.
- Painted pixels are `PaintImage`s (`src/render/paint-image.ts`): the GPU texture is the
  working copy. The CPU copy is split into 256 px tiles; a stroke marks the tiles it touched
  stale, and stale tiles are read back when needed (undo, crop, hit testing) or a few per
  idle frame, so no stroke waits on a whole image coming back from the GPU. A stroke that
  paints in place becomes a `pixelPatchCommand` holding only the rectangle it touched, from
  before the stroke; undo and redo swap it with what the image holds. Undo steps carry a
  `cost` in bytes, and the oldest are dropped once all of them pass 512 MB. Pixels are
  copied (on the GPU) before they are first painted (a file's image, or one shared with
  another layer), and that copy is a new image the stroke's command introduces, so it needs
  no patch. History is linear, so whenever a document state is current, every patch after it
  is reverted and every patch before it applied; that is what makes painting in place safe.
- The Files list is outside the document too. Removing a file is a command that also
  removes the layers placed from it (`layer.fileId`), and puts both back on undo. Once that
  step falls off the undo stack, its `releasesOnDrop` frees the file's pixels.
- **Every image has a known holder** (#73). Pixels live in the image store by id, outside
  JavaScript's garbage collector, so they are freed by hand. `Editor.imageHolders()` lists
  everything that may hold one: the document and every undo or redo step (History works
  out which images each step took out or brought in), the Files panel, the preview on
  screen, the text being typed and a stroke in progress. After every e2e test the leak
  check requires each stored image to have a holder and each image on screen to exist.
  Nothing frees images by this list: it only catches mistakes.
- **A text edit draws into one image** (#73). The first change of an edit makes a preview
  image; every later keystroke, font load or drag frame redraws into it with
  `ImageStore.replace`, and the command that ends the edit takes it over. Only an image no
  command holds yet is ever replaced, so undo always finds the pixels it left. Replacing
  bumps `ImageStore.revision`, which the JPEG-ify cache uses to tell new pixels from old.
- Selection, the active tool and the view (zoom/pan) are editor state, not document state,
  so they are not undoable.
- Continuous edits (a drag, a slider) show a **preview** document while in progress and
  commit one command at the end. Runs of small edits (arrow-key nudges) are merged into one
  undo step with `History.execute(cmd, coalesceKey)`.
- Files in the Files panel keep their pixels for the whole session, so they can be placed
  again after their layers are deleted.
- Scissor cut-outs are stored as polygons in layer coordinates (`src/model/cutout.ts`), so
  they move with the layer and stay editable. They are turned into a mask texture only when
  they change (see Rendering).

## Rendering

- `Compositor` (`src/render/compositor.ts`) draws each visible layer into an accumulation
  target, ping-ponging between two (half-float where supported). One full-canvas pass per
  layer: the fragment shader maps the canvas pixel into layer space with the inverse
  transform, samples the layer (bilinear, with a one-pixel anti-aliased edge), applies
  opacity, then blends with the layer below. Blend modes are done in the shader
  (`src/render/blend.ts`), not with GL blend state, so they are exact.
- Colours are premultiplied from upload to readback.
- Cut-out masks (`src/render/mask.ts`): each region is filled with the stencil buffer (a
  triangle fan counting the winding number, then a cover pass where it is non-zero) into a
  4× multisampled buffer, "add" regions writing 1 and "subtract" regions 0 per sample. The
  samples resolve into an R8 texture at the layer's resolution, capped at 2048 px a side.
  Feather is a two-pass Gaussian blur, run at reduced size once its sigma passes 4 px, so a
  big feather costs the same as a small one. The compositor caches one mask per layer and
  rebuilds it only when the cut-out object changes (the model is immutable), then multiplies
  the layer's coverage by it, inverted if the cut-out is.
- Eraser mask edits are a 1-channel `PaintImage` per layer (`layer.maskId`), the size of
  the layer. 128 leaves the cut-out as it is; the shader adds (value − 128) / 127 to the
  cut-out mask and clamps, so erasing hides even uncut pixels and Alt-erasing can show
  pixels the Scissors hid.
- Brush strokes (`src/render/brush.ts`): each dab writes its coverage into an R8 stroke
  buffer with MAX blending, so overlapping dabs never build up past the stroke's opacity;
  then the image is redrawn as `base × (1 − a) + paint × a` where the new dabs landed,
  from a copy of the image taken when the stroke began. Dabs are round in canvas pixels and
  drawn in the layer's own pixels, so they follow the layer's scale and rotation.
  `src/tools/stroke-path.ts` smooths the pointer path (quadratic curves through the
  midpoints) and spaces dabs evenly along it.
- Adjustments and filters (`src/render/adjust.ts`) never change a layer's pixels: the layer
  shader applies them as it samples. It unpremultiplies, then applies in order deep-fry
  sharpening (from the four neighbouring layer pixels), brightness, contrast, hue rotation,
  saturation (0 for black & white), the rest of deep-fry (more contrast and saturation, a
  warm cast, noise hashed from the layer pixel so it moves with the layer), and posterize,
  then premultiplies again. The same steps are in TypeScript in the same file, for the CPU
  reference. Layers with neither skip all of it.
- JPEG-ify ("needs more JPEG", `src/app/jpeg.ts`) can't run in a shader: the layer's pixels
  are read back asynchronously (into a pixel buffer, polled with a fence, so the main thread
  doesn't stall), re-encoded as JPEG a few times at low quality in a worker (or on the main
  thread where a worker can't draw), and the decoded result is cached per image and amount.
  The shader takes its colour from that texture and its alpha from the layer, so transparent
  edges stay clean. While a new amount encodes, the nearest finished one is shown; while the
  layer is being painted, none, so the stroke is visible. Painted images carry a revision
  number so the cache knows when to redo. A worker job that doesn't answer in 30 s restarts
  the worker once, then encoding moves to the main thread.
- `src/render/reference.ts` is a CPU implementation of the same math. Playwright tests
  render fixture documents on the GPU and compare them with it.
- `ScreenRenderer` (`src/render/viewport.ts`) draws the result to the window over a
  checkerboard, inside the neutral surround.
- Export renders the same document at full resolution into an offscreen framebuffer and reads
  the pixels back (`Compositor.readPixels`), without view aids, after waiting for any
  JPEG-ify still being made. Copy and Save share this (`Editor.exportPixels`). It renders the
  canvas, or the crop frame when it's on (`outputRect`, #102), which may reach past the
  canvas: the composite takes a `region`, and layers carry on outside the canvas.
- The screen composites a region too (`viewRegion`): the canvas, the crop frame and the layers
  that hang off the canvas, kept within half the canvas's longer side around it. When every
  layer is on the canvas that is just the canvas, so the cost is the same as before.
- **Speed (M7 speed pass).** A frame's budget at 60 fps is 16.7 ms, and on a 4K canvas the
  GPU's memory traffic is what fills it. So nothing during a drag may wait for the GPU:
  no allocations (each checks for errors, a round trip), no reading pixels back. A small
  layer is drawn in its own box, not over the whole canvas (`src/render/pass-rect.ts`).
  Masks are drawn into the buffers they had. `tests/e2e/speed.spec.ts` checks that drags
  allocate nothing; `npm run bench` measures main-thread time per interaction on a 4K
  canvas; Ctrl+Shift+F shows frame timing in the app, for checking on a real PC (this
  container's GPU is software, so its GPU timings mean nothing).
- Encoding (`src/app/export-encode.ts`, in a worker by `export.ts`, on the main thread where
  a worker can't draw): an opaque meme is a PNG from the canvas's own encoder, which is fast
  and exact when nothing is transparent; one with transparency goes through our PNG encoder
  (Sub filter, zlib via `CompressionStream`), which keeps exact straight alpha. JPEG is
  always 90% quality, flattened over white first. A 4K export is timed by a Playwright test.
- Clipboard and saving (`src/platform/clipboard.ts`, `save.ts`; Rust `clipboard.rs`,
  `save.rs`). In the app, raw RGBA goes to Rust over raw IPC (width and height in headers)
  and `arboard` puts it on the system clipboard: PNG and DIBV5 on Windows, PNG on X11 and
  Wayland. One clipboard object lives as long as the app, because on Linux the app itself
  serves what it copied. Pasting reads an image first, then a list of copied files, which
  go through the same import as dropped files. Save asks Rust for a path (the system Save
  dialog), and the extension picked decides PNG or JPEG; Rust writes only the path that
  dialog returned, once. Ctrl+V with only text does nothing unless a text box is being
  edited (#66). The CSP's `connect-src` must allow `ipc:` and `http://ipc.localhost`:
  without them Tauri silently falls back to a JSON channel that sends every byte as text,
  15 to 35 times slower for a big picture (#129; a unit test checks it). On Windows, Ctrl+V
  of a layer Ctrl+C copied checks the clipboard's sequence number first and, if nothing
  replaced it, pastes the layer without reading the picture back.
- Project files (M8, ADR 10). A `.meme` is a zip (`fflate`, PNGs stored uncompressed)
  holding `project.json` and PNGs. `src/model/project.ts` turns the document into that JSON
  and back: pure, with defaults for missing settings, unknown keys kept (`unknown` on each
  layer and on the project) and written back, `FORMAT` and its upgrade steps, and a
  `newer` flag. `src/app/project-file.ts` packs the zip and converts pixels: PNG keeps
  straight alpha, so paint (premultiplied) is unpremultiplied on the way out; an Eraser mask
  is a grey PNG. `src/app/project-io.ts` decides which images go in and reads them back;
  text is drawn again from its words (`TextEditing.restore`). The Editor keeps the project's
  name, its file and the document as last saved: "unsaved" compares the document by value
  (undo makes new objects) and the Files panel by ids. `src/platform/project.ts` and Rust's
  `project.rs` pick paths and move bytes: Rust writes only the project's own file (picked in
  its Save dialog, or one the user opened), via a temporary file so a failed save never
  leaves half a project. Ctrl+O in the app uses the system dialog, so an opened project's
  path is known and Ctrl+Shift+S saves over it. Closing the window asks the Editor first
  (`onCloseRequested`); a double-clicked `.meme` arrives as a command-line argument
  (`bundle.fileAssociations`).
- Text layers (`src/render/text.ts`) are drawn with Canvas 2D into an RGBA image whenever
  their text or style changes: the outline is a stroke with round joins drawn under the
  fill. The layer stores that image's id and size like an image layer does, so the
  compositor, adjustments, filters, hit testing and the Move tool treat text as a picture.
  Each change is a command bringing a newly drawn image (`editTextCommand`); the old image is
  kept for undo and freed when that step is dropped. While typing, every version is a
  preview, and the whole edit is one command when editing ends. Lines are laid out
  (`layoutText`, `src/model/text.ts`) the way CSS lays out a text box, with the font's own
  ascent and descent, so the on-canvas editor (a transparent `<textarea>` laid over the layer
  with the same font, line height, padding and transform) puts its caret on the drawn text.
  Dragging a text layer's corner with the Move tool previews by stretching, then redraws at
  the new font size, so text stays sharp.
- Fonts (docs/adr/0006): Rust lists installed families with `fontdb` on a background thread
  (`list_fonts`). Before text is drawn in a family, `document.fonts.load` readies it; a
  family that measures exactly like the generic fallbacks isn't drawable. The window
  (WebView2 on Windows) only knows the fonts that were installed when it started, so a font
  that is listed but not drawable was installed while the app is open: Rust reads its file
  (`read_font`, only for fonts in the last listing) and the page loads it as a `FontFace`.
  Anything still not drawable is reported and drawn in the bundled Anton instead. A font
  change on a selected layer waits for its font, so no layer is ever drawn in a fallback.

## Decisions

See `docs/adr/`.
