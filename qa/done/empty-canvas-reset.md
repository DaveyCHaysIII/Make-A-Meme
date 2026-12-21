# QA: Removing the last layer empties the canvas (#70)  (PR #71)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: Windows, dev-41f3568

You need two images, one with a transparent background (a GIF or PNG).

- [x] Open the transparent image (Ctrl+O) → it becomes the canvas, at its own size
- [x] Click its file in the Files panel and press Delete → the file and its layer go, and the canvas goes back to the start screen ("Drop images here"), with no empty transparent rectangle left behind. The status bar says "No image"
- [x] Drag the image back in from Explorer, dropping it near a corner of where the canvas was → it becomes the whole canvas again, centred, at its own size
- [x] Press Ctrl+Z twice → first back to the start screen, then the old canvas with its layer, at the old size
- [x] Open both images, so one is the canvas and the other is in the Files panel. Delete the canvas's layer in the Layers panel (select it, press Delete) → the canvas empties; both files stay in the Files panel
- [x] Double-click the other file → it becomes the canvas, at its own size
- [x] With two layers on the canvas, delete one → the canvas keeps its size

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: EndeavourOS, ThinkPad X1 Carbon 6th gen (Intel UHD 620), Wayland, dev build of 2026-12-21

- [x] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows (drag from the file manager instead of Explorer)
