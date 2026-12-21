# QA: New blank canvas  (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

- [ ] Open the app with nothing loaded → under "Drop images here" there's a **Start a blank canvas** link. Click it → the New canvas dialog opens with 1920 × 1080 and **Transparent** selected
- [ ] Click **Create 1920 × 1080** → the canvas is 1920 × 1080 (status bar), fitted to the window, shown as the transparent checkerboard, with one layer, "Blank canvas", selected
- [ ] Press **Ctrl+N** → the dialog opens again, and no new app window opens. Press **Escape** → it closes and nothing changes
- [ ] Click the **New canvas** button in the Files panel header (next to +) → the dialog opens. Click **9:16** → 1080 × 1920. Click **1:1** → 1080 × 1080. Type 800 and 600 → the Create button says "Create 800 × 600"
- [ ] Pick **Colour**, choose a colour, and press Enter → an 800 × 600 canvas in that colour, with one layer, "Background"
- [ ] Treat it like an image: drag a corner or edge handle with the Move tool → it stretches; paint on it with the Brush → the paint goes on that layer (no separate Paint layer); try Adjust (e.g. Hue) → its colour changes
- [ ] Paste or open an image, add a text, then press Ctrl+N and create a new canvas → everything is replaced by the blank canvas. Press **Ctrl+Z** once → the image, the text and the old canvas size are all back. Ctrl+Y → the blank canvas again
- [ ] Type 0 or 99999 as a size and create → the size is kept between 1 and the limit the dialog names (normally 8,192 px)
- [ ] Copy (Ctrl+C) or save (Ctrl+S) a transparent blank canvas with some text on it → the PNG has a transparent background; with a coloured canvas, the colour

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
