# Make-A-Meme spec (MVP)

## Context
Photoshop costs a subscription, GIMP is hard to remember, Aseprite is built for pixel art, and Paint has no layers. The goal is a **quick meme-making tool**, not a full editor: import or paste several images, mask and adjust them, add meme text, then export or copy the result. A second goal is to show **agentic software development**, so the repo, its process docs and its PR history are part of what we deliver. There are no services, no APIs and no AI-generated images. Agents write the tooling.

The folder is empty, so this is a new project. Decisions so far: **Tauri 2 + TypeScript + WebGL2**, a **new GitHub repo with one PR per milestone**, and an MVP that includes **text layers, clipboard in/out, color adjustments (a saturation/B&W slider and similar) and fun filters**.

---

## Opinions

### Why this stack
- **Agents can check their own work.** The app's UI is a web page, so in the Linux container an agent can run it in Chromium, drive it with Playwright, screenshot it and compare images. An agent that can see its result makes far fewer mistakes, which is the main reason to pick this stack.
- **WebGL2 does the heavy pixel work on the GPU**: compositing, blend modes, masks and color adjustments are each one shader pass per layer, so a 4K canvas stays at 60fps.
- **Tauri's Rust side stays small**: file dialogs, the clipboard (image read/write), saving files and the installers. The Windows installer is about 5–10 MB and uses WebView2, which ships with Windows 10 and 11.
- **Linux is a second, optional platform.** CI also builds an AppImage and a `.deb`, which run in WebKitGTK instead of Chromium. The Linux build must pass CI like the Windows one, but its manual QA is optional and never blocks a release (see docs/WORKFLOW.md). Native code must work on both: for the clipboard, use a cross-platform crate such as `arboard`, which covers Windows, X11 and Wayland, not Windows-only APIs.
- **Avoid:** Electron (150 MB and slow to start), and C#/WinUI (agents can't build or run it on Linux).

### Architecture
```
src/
  model/        Pure TS document: Document → Layer[] (ImageLayer | TextLayer)
                Layer = { transform, opacity, blendMode, visible, mask?, adjustments, filters }
                Immutable updates; no DOM or GL imports → unit-testable in Node
  commands/     Command pattern for undo/redo (do/undo per command; cut-out edits store
                the polygon list, which is tiny, so undo is nearly free)
  render/       WebGL2 compositor: one textured quad per layer; one fragment shader
                handles mask × opacity × adjustments × blend mode; ping-pong framebuffers.
                Same renderer used for viewport AND full-res export (one code path)
  tools/        Move/Transform, Scissors, Brush, Eraser, Text, Crop, Eyedropper — each a small state machine
                fed pointer events, emits commands
  ui/           Thin UI (Preact or vanilla + a tiny store). Top tool bar, Files panel (left),
                Layers + properties panel (right), canvas viewport (zoom/pan),
                status bar. UI never touches pixels directly
  platform/     Interface for file open/save/clipboard; Tauri impl + browser impl
                (browser impl lets Playwright test everything without Tauri)
src-tauri/      Rust: clipboard image get/set (arboard crate), fs, dialogs
```
Main rule: **the model is pure data, the renderer is a function of the model, and tools emit commands.** This makes undo easy, lets us test each part on its own, and gives agents clear boundaries so parallel work doesn't collide.

Project files (`.meme`, M8, ADR 10) are a zip holding `project.json`, all the document's data, plus PNGs only for pixels nothing else can rebuild: imported images, Brush paint and Eraser masks. The app recreates the rest (text, cut-outs, adjustments, filters, the crop frame) from data, so later versions mostly add settings, and an old file's missing settings mean "off".

### What's cheap and what's expensive
| Cheap (GPU or trivial) | Moderate (needs care) | Expensive (defer or avoid) |
|---|---|---|
| Move, scale, rotate, flip | Gaussian blur and mask feathering (separable, two passes) | Smart select or background removal without AI (GrabCut) |
| Opacity, blend modes, scissors cut-out (filling a polygon into the mask, redone only when the shape changes) | Mask brush on large images, after the MVP (upload only dirty tiles to the GPU) | Content-aware fill (PatchMatch) |
| Saturation, B&W, hue, brightness, contrast | Undo memory (a 4000×3000 RGBA layer is about 48 MB, so diff the tiles) | Animated GIF export (color quantization) |
| Text layers (canvas-rendered, then a texture) | Very large imports (downscale above about 8K) | Liquify/warp meshes, video |
| Crop, canvas resize, PNG export | Magic wand flood fill (CPU, fine below 20 MP) | |
| Deep-fry: noise, posterize, sharpen | JPEG-ify (repeated encodes at low quality) | |
| Clipboard copy and paste | Outline/sticker stroke (dilating the alpha channel) | |

### Features that suit memes (beyond the MVP)
- **Ctrl+V as a new layer** and **Ctrl+Shift+C to copy the composite**, so the whole loop stays in the clipboard.
- **Caption presets**: classic top/bottom text, a white "Twitter caption" bar above the image, and a "Drake"-style 2×2 grid layout.
- **Sticker outline**: a white stroke around a cut-out layer.
- **Needs more JPEG** slider, and a one-click deep fry.
- **Magic wand / color-key** to mask out a solid background (the first item after the MVP).
- **Auto-fit canvas** to the first image, plus quick crop presets (1:1, 16:9, 9:16).
- **Fonts:** bundle open fonts such as Anton (Impact-like) and Oswald, and also list the installed system fonts, which includes Impact on Windows (Linux usually has no Impact, so the bundled fonts are the default there). We don't redistribute Impact itself.

---

## Layout
```
┌──────────────────────────────────────────────────────────────────────┐
│ [Move] [Scissors] [Brush] [Eraser] [Text] [Crop] [Eyedropper]  │ tool options… │  ← tool bar
├────────────┬───────────────────────────────────────────┬─────────────┤
│  FILES     │                                           │  LAYERS     │
│ ┌──┐ cat   │                                           │ 👁 Text "TOP"│
│ └──┘ .png  │          working surface (canvas)         │ 👁 Face ✂    │
│ ┌──┐ paste │      wheel = zoom toward cursor           │ 👁 Background│
│ └──┘ #2    │      Space-drag / middle-drag = pan        │─────────────│
│            │                                           │ Properties: │
│ [+ Import] │                                           │ opacity,    │
│            │                                           │ blend, color│
├────────────┴───────────────────────────────────────────┴─────────────┤
│ 1920×1080 · 67% · [Fit] [100%]                                        │  ← status bar
└──────────────────────────────────────────────────────────────────────┘
```
- **Top bar: every tool is here**, each with an icon and a one-letter shortcut (V Move, S Scissors, B Brush, E Eraser, T Text, C Crop, I Eyedropper). The selected tool's options (size, hardness, color, feather and so on) appear at the right end of the same bar, so there's no separate options panel.
- **Left: Files panel**, the images you've brought in this session: imported files, drag-and-dropped files and clipboard pastes, shown as thumbnails. Double-click or drag one onto the canvas to make it a layer; the same file can be used more than once. Importing a file only adds it to this panel, apart from the first one, which becomes a layer automatically and sets the canvas size. When the last layer is removed (deleted, or removed with its file), the canvas goes back to empty, so the next image placed sets the canvas size again (#70).
- **Center: the working surface**, which takes most of the window. **The mouse wheel zooms toward the cursor**, with smooth steps from 5% to 3200%. Space-drag or middle-drag pans. Ctrl+0 fits the image to the window and Ctrl+1 shows 100%, also while text is being typed (#84). The area outside the canvas is shown as a neutral grey.
- **Right: Layers panel** with properties for the selected layer underneath: opacity, blend mode, color adjustments and filters.
- Both side panels can be resized, and Tab hides them to show only the canvas.

## The MVP

1. **Import into the Files panel**: a file dialog, drag-and-drop and Ctrl+V. Files go into the left panel and become layers when placed; the first one is placed automatically and sets the canvas size.
1b. **Canvas navigation**: wheel zoom toward the cursor, pan, Fit and 100%.
2. **Layers panel**: reorder, show/hide, opacity, blend mode (normal, multiply, screen, overlay), duplicate and delete.
3. **Transform tool**: move, scale and rotate with on-canvas handles, Shift to keep the aspect ratio, and arrow keys to nudge.
4. **Scissors tool (cut-out mask), which must be simple**: select a layer and press **S**.
   - **Click to place points.** A rubber-band line follows the cursor. **Click the first point** (it highlights when the cursor is close), double-click or press **Enter** to close the shape. **Backspace** removes the last point and **Esc** cancels.
   - **Hold and drag** to draw freehand like a lasso. Clicks and drags can be mixed in one shape.
   - When the shape closes, **the inside is kept and the outside is hidden**. The hidden part is masked, not deleted.
   - **After closing, the points stay editable**: drag one to fix the cut, or click an edge to add a point. The shape is stored as a polygon, so it can be re-edited at any time.
   - Options: a **Feather** slider for soft edges, **Invert** (keep the outside instead), and **Add/Subtract**: hold Shift to add another cut-out region, or Alt to cut a hole.
   - One-click **"Remove cut-out"** restores the full image, and **"Crop to cut-out"** trims the layer to the shape's bounds.
4b. **Brush and Eraser**:
   - **Brush (B)** paints a color onto the selected layer, or onto a new "Paint" layer if a text layer is selected or no layer is. It has size, hardness, opacity and color settings, `[`/`]` change the size, and Alt-click picks a color from the canvas.
   - **Eraser (E)** hides parts of the selected layer by painting into the same mask as the scissors, so erased areas can be painted back in (Alt-drag restores). This doubles as the soft touch-up tool for scissor cut-outs.
   - Strokes are drawn as round dabs along the mouse path, smoothed between points, on the GPU. Only the area a stroke touches is saved for undo.
5. **Color adjustments for each layer**: saturation (0 = B&W), brightness, contrast, hue and a "Black & White" toggle. They're live sliders that never change the original pixels.
6. **Text layers**: Impact-style white fill with a black outline, editable on the canvas, with font, size, color and outline width. Includes top/bottom caption presets.
   - Text placed with a click wraps at the image's width (less the caption margin) but is only as wide as its longest line, like a click-made text box in a slide editor. If it grows past an edge it slides back onto the image. Dragging a side handle fixes the box width instead (#74).
   - A text layer holds at most 3,000 characters. Typing stops there, and a paste that would go past it is refused whole with a message, so a long log pasted by mistake never lands half-inserted (#76).
7. **Fun filters**: Deep-fry (saturation, contrast, sharpening and noise), JPEG-ify (a quality slider) and posterize.
8. **Undo/redo** for everything (Ctrl+Z, Ctrl+Y).
9. **Export**: PNG or JPEG to a file, and **Ctrl+Shift+C** (or the Copy button) to copy the composite to the clipboard. **Ctrl+C copies the selected layer** (#119): Ctrl+V in Make-A-Meme pastes it back as a real layer (text stays text), 10 px further each time, while other apps get a picture of just that layer. With no layer selected, Ctrl+C copies the composite.
10. **Speed targets**: cold start under 1 s, interactions at 60fps on a 4K canvas, and export under 500 ms.

---

## Branching and QA gates (set up in M0)

```
feat/<name> ──PR──▶ dev ──"Release" PR──▶ main (production)
   must bring QA tasks      QA tasks must all be checked off
```

**QA tasks live in the repo as files**, so they're versioned, reviewable, and enforced by CI without depending on any outside service:
- Each feature PR **must add** `qa/pending/<feature>.md`, a checklist of manual test steps on Windows, each with its expected result:
  ```md
  # QA: Scissors tool  (PR #12)
  - [ ] Paste two images, press S, click 5 points, click the first point → outside is hidden
  - [ ] Drag a point after closing → cut-out updates live
  - [ ] Ctrl+Z after closing → the cut-out is removed, the image is intact
  ```
- **Gate 1, feature → dev** (the `qa-attached` CI check): fails unless the PR adds or changes at least one file under `qa/pending/` containing at least one `- [ ]` item. A PR labeled `no-qa` skips this, for docs and CI-only changes.
- **Gate 2, dev → main** (the `qa-complete` CI check): fails if any file under `qa/pending/` still has an unchecked required `- [ ]`. Tasks under an `(optional)` heading, such as `## Linux (optional)`, never block. QA is done on the **dev build**: every merge to dev has CI publish an installable Windows and Linux pre-release (`dev-<short-sha>`). The owner installs it, run the steps, then tick the boxes and move the files to `qa/done/` in a small PR to dev (or asks an agent to move them after they've ticked them).
- **The release PR** from dev to main gets a generated changelog listing the QA files it ships. Merging it tags a version (`v0.x.y`) and CI publishes the Windows and Linux installers as a GitHub Release. The release notes start with a QA summary: for each checklist, how far the Windows and Linux checks got and on what machine.

**GitHub branch protection:**
- `main`: changes only by PR, only from `dev` (the `source-is-dev` check), with `qa-complete`, tests and the Windows and Linux builds required.
- `dev`: changes only by PR, with `qa-attached`, tests, lint and golden-image tests required.
- No direct pushes to either branch. Agents work only on `feat/*` branches.

**Rules for agents (written into CLAUDE.md):**
- Agents write the QA tasks with each feature, because they know what changed and what could break.
- **Agents never tick QA boxes.** Only the repo owner does, after running the steps on Windows. Automated tests are separate from QA; QA means a person checking the build.
- Agents open PRs to `dev` only, never to `main`. Release PRs are opened when the owner asks.

The gate checks are small scripts (`scripts/qa-check.ts`, run by `.github/workflows/qa-gates.yml`) with their own unit tests.

## Agentic workflow (part of the deliverable)
- **Repo scaffolding first** (milestone 0): `CLAUDE.md` with the architecture rules above, coding conventions and how to run tests; `docs/SPEC.md` (this MVP); `docs/ARCHITECTURE.md`; `docs/adr/` with short decision records (why Tauri, why WebGL2, why the command pattern).
- **One GitHub issue per milestone**, each with acceptance criteria. An agent works on a `feat/<milestone>` branch, opens a PR **to `dev`** that includes its QA file, runs `/code-review` on it, and fixes what the review finds before merging. The PR descriptions link back to the issue.
- **Automated checks that agents rely on:**
  - `vitest`: unit tests for the model, the commands and undo, and the pixel math, run against a CPU reference implementation of each shader so the GPU output can be compared.
  - `Playwright` with **golden-image tests**: load a fixture document, render it and compare against a reference PNG with a small tolerance. This is the image editor's equivalent of an assertion.
  - `tsc --noEmit`, `eslint`, `cargo clippy`.
- **GitHub Actions**: on Linux, lint, unit tests and Playwright for every PR. On `windows-latest`, `tauri build`, uploading the `.msi`/`.exe` installer as an artifact on main and on tags.
- Optionally, a `SessionStart` hook so every cloud agent session installs dependencies automatically.

## Milestones (one PR each)
- **M0 Scaffold**: Tauri 2 + Vite + TS project, CLAUDE.md, docs, an empty canvas window, and CI (Linux tests, the Windows build, dev pre-releases, release tagging). Also the **branch and QA system**: the `dev` branch, the QA gate scripts and workflows, a PR template with a QA section, `qa/pending/` and `qa/done/`, and branch protection on `main` and `dev`. M0 is the first PR to `dev` and ships its own QA file: "install the dev build, the window opens".
- **M1 Document + renderer**: the model, the command/undo system and the WebGL2 compositor drawing image layers. Import through the dialog and drag-and-drop. Golden tests.
- **M2 App shell + layout**: the top tool bar, Files panel, Layers/properties panel, wheel zoom and pan, the Move/Transform tool, and placing files as layers.
- **M3 Scissors tool**: the cut-out shape is stored on the layer as polygons in the layer's own coordinates, so it moves with the layer. It's turned into a mask texture only when it changes, then feathered with a blur pass. Covers click and freehand placement, closing the shape, editing points, add/subtract/invert, and undo. Golden tests use fixed shapes.
- **M3b Brush + Eraser**: GPU dab painting, color and eyedropper, an eraser that paints into the mask, and undo that saves only the area a stroke touched. Golden tests replay recorded strokes.
- **M4 Adjustments + filters**: saturation, B&W, hue, brightness and contrast, plus deep-fry, JPEG-ify and posterize.
- **M5 Text layers + caption presets + bundled fonts**.
- **M6 Clipboard + export**: paste as a layer, copy the composite, save PNG/JPEG. Includes the Rust clipboard commands, which must work on Windows and on Linux (X11 and Wayland).
- **M7 Polish**: shortcut sheet (listing Fit / Ctrl+0, #84), speed pass against the targets, installer icon, README with GIFs, touchpad use (#48: two-finger scroll and pinch), tested on a Linux laptop and on Windows, and **no image leaks** (#73: every image has a known holder, a leak check in the tests, and one preview image per text edit), Ctrl+0 and Ctrl+1 working while text is edited (#84), and a **new blank canvas** (#85): 1920 × 1080 by default with a transparent background, any size or a 1:1, 16:9 or 9:16 preset, made as an ordinary image layer you can move, stretch and paint like any image, replacing the current canvas as one undo step (Ctrl+N). Touchpad (#48): a two-finger scroll pans and a pinch or Ctrl+wheel zooms; a mouse wheel still zooms. The shortcut sheet opens with ? or F1, or from the status bar. The Properties panel fits its default and narrowest widths (#89). Text images are capped at the GPU's texture limit, keeping the last good render (#79). CI pins its Rust version and build machines (#92). A **crop frame** (#102, ADR 9): the Crop tool (C) puts a frame on the document with handles like the Move tool; Copy and Save take only what's inside it. There is no Apply step: the frame stays editable, can be turned off (it remembers its place) or Reset to the canvas, can grow past the canvas (transparent there), and has width × height fields and a pinned row in the Layers panel. Outside it is darkened, lighter in other tools. It changes nothing else in the picture. It has its own look, unlike the Move tool's blue box (#111): a white frame with corner brackets and edge bars, and a rule-of-thirds grid toggled from the Crop tool bar and remembered. Ctrl+C copies the selected layer and Ctrl+Shift+C the whole meme (#119). Speed pass: a small layer is drawn in its own box rather than over the whole canvas, a Scissors drag allocates no GPU buffers, `npm run bench` measures interactions on a 4K canvas, and **Ctrl+Shift+F** shows frame timing in the status bar so the 60 fps target can be checked on a real PC. 
- **M8 Project files** (#124, ADR 10), added before 1.0 after the owner's free-form testing (#121) showed that closing the window lost every layer:
  - Ctrl+Shift+S saves a `.meme` project, and Ctrl+O, a drag onto the window, or a double-click opens one. Ctrl+S still saves the picture.
  - The title bar marks unsaved changes. Closing, opening another project or Ctrl+N asks first.
  - A version 1 sample file stays in the tests.

Then **1.0**, released only once every QA checklist is ticked on Windows and on Linux, and the owner's free-form testing is done (`docs/WORKFLOW.md`).

## Verification
- On every PR, CI runs unit tests, the Playwright golden-image tests and the Windows and Linux builds.
- After each milestone, the agent drives the web build in the container with Playwright, takes screenshots and attaches them to the PR.
- Final check: install the CI-built `.exe` on a Windows machine, then paste two images, cut a face out of one with the scissors, set its saturation to 0, add top and bottom text, press Ctrl+Shift+C and paste the result into Discord.
