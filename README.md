# MemeForge

A quick, snappy image editor for Windows (and Linux), built for making memes. Import or paste a few
images, cut them out, tweak their colors, slap on some text, and copy the result straight
into Discord.

No subscription, no accounts, no AI-generated images, no network.

> **Status: in development.** The latest release is **0.2.0**: import, layers, the Move tool
> and Scissors. The `dev` builds add the Brush, Eraser, colour adjustments and filters. Text
> (M5), and copying or saving the finished meme (M6), are next. See
> [`docs/SPEC.md`](docs/SPEC.md) for the plan.

![MemeForge 0.2.0 as it opens: the tool bar, the Files panel, the empty canvas with "Drop images here", and the Layers panel](docs/screenshots/readme-0.2.png)

*MemeForge 0.2.0, as it opens.*

## How to use (0.2.0)

Download the installer from [Releases](https://github.com/DaveyCHaysIII/memeforge/releases):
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
5. **Change a layer** in the Properties panel: opacity and blend mode.
6. **Ctrl+Z** undoes, **Ctrl+Y** redoes. **Ctrl+0** fits the canvas in the window; the mouse
   wheel zooms and **Space**-drag pans.

There is no way to save or copy the result yet: that's M6.

## Planned for the MVP

- [x] Files panel, layers, wheel zoom and pan
- [x] **Scissors**: click points around something; the inside is kept, the outside is hidden (non-destructive)
- [x] Brush and eraser *(on `dev`)*
- [x] Color adjustments: saturation (black & white), hue, brightness, contrast *(on `dev`)*
- [x] Deep-fry, JPEG-ify and posterize filters *(on `dev`)*
- [ ] Meme text with outlines, top/bottom caption presets
- [ ] Paste with Ctrl+V; copy the finished meme with Ctrl+Shift+C; save PNG or JPEG

## How this was built

MemeForge is built mostly by AI coding agents (Claude Code), under a process the owner runs:
feature branches → `dev` → `main`, where every feature must bring a manual QA checklist, every
release must have it ticked off by a person on a real machine, and the owner reads the code
every second milestone.

- [`docs/BUILDING-WITH-AGENTS.md`](docs/BUILDING-WITH-AGENTS.md): who does what, what the
  process caught, and a changelog of how the process changed.
- [`docs/WORKFLOW.md`](docs/WORKFLOW.md) and [`CLAUDE.md`](CLAUDE.md): the rules, and the CI
  gates that enforce them.
- An example milestone: [M3b, Brush and Eraser](https://github.com/DaveyCHaysIII/memeforge/pull/34),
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
   `sudo apt install ./MemeForge_*.deb`. For development, `npm run tauri dev` opens the
   desktop window.

If the window opens blank or flickers, usually on NVIDIA graphics, start it with
`WEBKIT_DISABLE_DMABUF_RENDERER=1`. That's a known issue with the WebKitGTK engine Linux uses.
