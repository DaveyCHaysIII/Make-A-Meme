# Make-A-Meme

*Formerly MemeForge: releases 0.2.0 and 0.3.0 came out under that name; 0.4.0 is the first as Make-A-Meme.*

A quick, snappy image editor for Windows (and Linux), built for making memes. Import or paste a few
images, cut them out, tweak their colors, slap on some text, and copy the result straight
into Discord.

No subscription, no accounts, no AI-generated images, no network.

> **Status: in development.** The latest release is **0.4.0**, the first under the name
> Make-A-Meme: meme text with outlines, top and bottom captions and your installed fonts
> (M5), plus pasting images with Ctrl+V and copying or saving the finished meme (M6). Every item
> on the MVP list below is now done. M7, polish (crop, a blank canvas, the shortcut sheet
> and a speed pass among it), comes next, then 1.0. See
> [`docs/SPEC.md`](docs/SPEC.md) for the plan.

![Make-A-Meme with a photo of a snowflake on the canvas and "Top Text" and "Bottom Text" captions in white Anton with a black outline. The Text tool is selected, and the tool bar shows its font, size, colour, outline and alignment options and the Top text and Bottom text buttons. The status bar shows Fit, 100%, Copy and Save…](docs/screenshots/readme-0.4.webp)

*Make-A-Meme 0.4.0 with top and bottom captions. Screenshot by the owner on Windows, taken on
the last dev build before the version number changed, so the title bar says 0.3.0. Photo:
[“Snowflake (lumehelves)”](https://commons.wikimedia.org/wiki/File:Snowflake_(lumehelves).jpg), Wikimedia Commons, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).*

## How to use (0.4.0)

Download the installer from [Releases](https://github.com/DaveyCHaysIII/make-a-meme/releases):
the `.exe` for Windows, or the `.AppImage` / `.deb` for Linux.

1. **Open images** with **Ctrl+O**, or drag them onto the window. They appear in the
   **Files** panel; the first one becomes the canvas.
2. **Place a file** on the canvas by double-clicking it in Files. Each placement is a layer
   in the **Layers** panel (drag rows to reorder, double-click a name to rename).
3. **Move, scale and rotate** a layer with the **Move** tool (**V**): drag it, drag a corner
   handle, or drag the round handle to rotate. Arrow keys nudge it.
4. **Cut something out** with **Scissors** (**S**): click points around it and click the
   first point to close the shape. What's inside stays; the rest is hidden, never deleted.
   **Shift** adds another shape, **Alt** cuts a hole.
5. **Paint** with the **Brush** (**B**) and **erase** with the **Eraser** (**E**). **[** and
   **]** change the size. The Eraser only hides pixels: hold **Alt** and drag to bring them
   back. **Alt**-click with the Brush, or use the **Eyedropper** (**I**), to pick a colour
   from the canvas.
6. **Change a layer** in the Properties panel: opacity, blend mode, **Adjust** (brightness,
   contrast, saturation, hue, black & white) and **Filters** (deep fry, JPEG, posterize).
   **Deep fry** does it all in one click. Click any number next to a slider to type an exact
   value.
7. **Add text** with the **Text** tool (**T**): click and type. Long text wraps at the
   image's edges, up to 3,000 characters. **Top text** and **Bottom text** make classic
   captions. Pick the font (any installed font; Anton is built in), size, colours, outline
   and alignment in the tool bar. With the Move tool, drag a corner to resize the text, or a
   side to re-wrap it. Escape or a click outside finishes; double-click text to edit it again.
8. **Paste** an image or a screenshot with **Ctrl+V**: it becomes a new layer.
9. **Copy the finished meme** with **Ctrl+Shift+C** (Ctrl+C copies just the selected layer) and paste it into Discord,
   or **save** it as PNG or JPEG with **Ctrl+S**. Both are also in the status bar.
10. **Ctrl+Z** undoes, **Ctrl+Y** redoes. **Ctrl+0** (or **Fit** in the status bar) fits the
    canvas in the window; the mouse wheel zooms and **Space**-drag pans.

![The same snowflake, edited: a cut-out being adjusted with Scissors, green brush strokes, the hue shifted to -104°, saturation at 63%, and the fry and posterize filters on](docs/screenshots/readme-0.3-editing.webp)

*Brush strokes, adjustments and filters on one layer, with the Scissors cut-out being edited.
Photo: [“Snowflake (lumehelves)”](https://commons.wikimedia.org/wiki/File:Snowflake_(lumehelves).jpg), Wikimedia Commons, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), edited in MemeForge (cut out, painted on, colours and filters changed).*

## Planned for the MVP

- [x] Files panel, layers, wheel zoom and pan
- [x] **Scissors**: click points around something; the inside is kept, the outside is hidden (non-destructive)
- [x] Brush, eraser and eyedropper
- [x] Color adjustments: saturation (black & white), hue, brightness, contrast
- [x] Deep-fry, JPEG-ify and posterize filters
- [x] Meme text with outlines, top/bottom caption presets
- [x] Paste with Ctrl+V; copy the finished meme with Ctrl+Shift+C; save PNG or JPEG

## How this was built

Make-A-Meme is built mostly by AI coding agents (Claude Code), under a process the owner runs:
feature branches → `dev` → `main`, where every feature must bring a manual QA checklist, every
release must have it ticked off by a person on a real machine, and the owner reads the code
every second milestone.

- [`docs/BUILDING-WITH-AGENTS.md`](docs/BUILDING-WITH-AGENTS.md): who does what, what the
  process caught, and a changelog of how the process changed.
- [`docs/WORKFLOW.md`](docs/WORKFLOW.md) and [`CLAUDE.md`](CLAUDE.md): the rules, and the CI
  gates that enforce them.
- An example milestone: [M3b, Brush and Eraser](https://github.com/DaveyCHaysIII/make-a-meme/pull/34),
  its [QA checklist](qa/done/m3b-brush-eraser.md), and the
  [code tour](docs/tours/m3b-m4.md) written for the owner's review.
- Finished QA in [`qa/done/`](qa/done/), decisions in [`docs/adr/`](docs/adr/).

## Development

New to the code? [`docs/CODE-MAP.md`](docs/CODE-MAP.md) is a guided reading route through it.

Requires Node 22 and Rust (stable).

```bash
npm ci
npm run dev          # browser build on http://localhost:1420
npm run tauri dev    # desktop window
npm test && npm run e2e
```

Installers are built by CI: pre-releases from `dev`, releases from `main`. Each release has a
Windows installer (`.exe`, `.msi`) and a Linux `.AppImage` and `.deb`. Windows builds are
checked by hand before every release; Linux checks are optional, and each release's notes say
how far each platform was tested and on what machine.

### Building on Linux

Tested on Ubuntu 22.04 and 24.04; other distros need the same libraries under their own
package names (see [Tauri's prerequisites](https://v2.tauri.app/start/prerequisites/#linux)).

1. Install the system libraries:

   ```bash
   sudo apt update
   sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
   ```

2. Install [Node 22](https://nodejs.org/) and Rust (stable), for example through
   [rustup](https://rustup.rs/):

   ```bash
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
   ```

3. Build:

   ```bash
   npm ci
   npx tauri build --bundles appimage,deb
   ```

   The installers land in `src-tauri/target/release/bundle/appimage/` and `.../bundle/deb/`.
   Run the AppImage directly (`chmod +x` it first), or install the `.deb` with
   `sudo apt install ./Make-A-Meme_*.deb`. For development, `npm run tauri dev` opens the
   desktop window.

If the window opens blank or flickers, usually on NVIDIA graphics, start it with
`WEBKIT_DISABLE_DMABUF_RENDERER=1`. That's a known issue with the WebKitGTK engine Linux uses.

## Licence

Make-A-Meme is free and open source under the [MIT License](LICENSE): use it, copy it, fork it,
change it, sell it, bundle it, as long as the licence notice stays with copies of the code
(see [ADR 8](docs/adr/0008-name-and-licence.md)).

Things it includes keep their own licences:

- **Anton**, the bundled meme font: SIL Open Font License 1.1,
  [`public/licenses/Anton-OFL.txt`](public/licenses/Anton-OFL.txt), which also ships inside the app.
- **The README's screenshots** show a photo under CC BY 4.0; see
  [`docs/screenshots/CREDITS.md`](docs/screenshots/CREDITS.md).
