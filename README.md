# MemeForge

A quick, snappy image editor for Windows (and Linux), built for making memes. Import or paste a few
images, cut them out, tweak their colors, slap on some text, and copy the result straight
into Discord.

No subscription, no accounts, no AI-generated images, no network.

> **Status:** M0 (scaffold). See [`docs/SPEC.md`](docs/SPEC.md) for the plan and milestones.

## Planned for the MVP

- Files panel, layers, wheel zoom and pan
- **Scissors**: click points around something; the inside is kept, the outside is hidden (non-destructive)
- Brush and eraser
- Color adjustments: saturation (black & white), hue, brightness, contrast
- Meme text with outlines, top/bottom caption presets
- Deep-fry, JPEG-ify and posterize filters
- Paste with Ctrl+V; copy the finished meme with Ctrl+Shift+C

## Built agentically

This project is built mostly by AI coding agents, under a human-owned process:
feature branches → `dev` → `main`, where every feature must bring manual QA tasks and every
release must have them all checked off. See [`docs/WORKFLOW.md`](docs/WORKFLOW.md) and
[`CLAUDE.md`](CLAUDE.md).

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
