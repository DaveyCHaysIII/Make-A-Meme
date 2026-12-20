# QA: Removing the last layer empties the canvas (#70)  (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

You need two images, one with a transparent background (a GIF or PNG).

- [ ] Open the transparent image (Ctrl+O) → it becomes the canvas, at its own size
- [ ] Click its file in the Files panel and press Delete → the file and its layer go, and the canvas goes back to the start screen ("Open or drop an image"), with no empty transparent rectangle left behind. The status bar shows no canvas size
- [ ] Drag the image back in from Explorer, dropping it near a corner of where the canvas was → it becomes the whole canvas again, centred, at its own size
- [ ] Press Ctrl+Z twice → first back to the start screen, then the old canvas with its layer, at the old size
- [ ] Open both images, so one is the canvas and the other is in the Files panel. Delete the canvas's layer in the Layers panel (select it, press Delete) → the canvas empties; both files stay in the Files panel
- [ ] Double-click the other file → it becomes the canvas, at its own size
- [ ] With two layers on the canvas, delete one → the canvas keeps its size

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows (drag from the file manager instead of Explorer)
