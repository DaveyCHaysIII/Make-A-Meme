# QA: Linux backfill for 1.0, the early features  (PR #65)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

These checklists come from before the Linux builds and have no Linux section: M0, M1, M2,
M3, scissors-show-hidden, toolbar-no-wrap and version-in-title. This file checks only what
no later Linux checklist already does. Opening files (Ctrl+O, drag and drop), the Files and
Layers panels, undo, Ctrl+J and basic Scissors with Feather and Crop are left out: the
Linux builds, file drop, M3b, M4 and UI polish checklists cover them.

It's all Linux, so it doesn't block releases before 1.0. From 1.0 on, the `qa-complete`
check requires it, like every Linux section (docs/WORKFLOW.md).

## Linux (optional)

Doesn't block a release before 1.0. Leave it unticked until you've checked it.

Tested on: EndeavourOS, ThinkPad X1 Carbon 6th gen (Intel UHD 620), Wayland, dev build of 2026-12-21

**The window and the canvas (M0, M1)**

- [x] Resize the window and maximize it, with and without an image open → the grey surface fills it with no flicker or black areas, and the image stays centred and re-fits
- [x] Open a PNG with a transparent background over a photo → its edges have no dark or white fringe; on its own, its transparent parts show a grey-and-white checkerboard
- [x] Open a large phone photo (12 MP or more) → it opens within a second or two and isn't rotated sideways
- [x] Open a big photo (e.g. 4000×3000) shown well below 100% → fine detail looks smooth, with no shimmering or moiré
- [x] With an image open, suspend the laptop and wake it → the image is still shown (a brief "Graphics reset, restoring…" is fine)
- [x] Hold Ctrl+O down for a second → only one file dialog opens

**The app shell and Move (M2)**

- [x] Drag the dividers next to the side panels, close and reopen the app → the widths are remembered
- [x] Click the canvas, press Tab → both side panels hide; Tab again → they come back
- [x] Scroll the mouse wheel over the image → it zooms around the pointer; zoom stops at 5% and 3200%, and far in the pixels are crisp squares
- [x] Hold Space and drag, and drag with the middle mouse button → the canvas pans (skip the middle button if you only have a touchpad)
- [x] Ctrl+0 / Fit, and Ctrl+1 / 100% → the image fits the window, then shows at actual size
- [x] Drag a corner handle with Shift → it keeps its proportions; drag a side handle → it stretches one way; drag the round handle with Shift → it rotates in 15° steps
- [x] Press the arrow keys, then Shift+arrows → 1 px, then 10 px per press; one Ctrl+Z undoes the whole run
- [x] The flip and reset buttons at the top right → they mirror the layer, then restore its size and rotation
- [x] Click a layer's eye → it hides and shows; double-click its name and type a new one with letters like V, S and B → it's renamed, and no tool changes
- [x] Set a layer's Blend to Multiply → it darkens what's under it and shows a "multiply" badge

**Scissors (M3, scissors-show-hidden)**

- [x] With Scissors, click 3 points and press Enter → the shape closes; on another try, double-click the last point → it closes too
- [x] Click a few points and press Backspace twice → the last two points go; Esc → the shape is cancelled
- [x] Hold and drag like a lasso, then mix clicks and drags in one shape → it closes and follows your drawing smoothly
- [x] Hold Shift and draw a second shape → that part is kept too; hold Alt and draw inside → it cuts a hole
- [x] Drag one of the cut-out's points, then press on an edge and drag → the point moves and a new point is added; Esc during a drag → it snaps back
- [x] Tick Invert → the inside hides and the outside shows; Remove cut-out → the whole photo is back
- [x] While Scissors is active, the hidden part of the layer shows faintly; press V → it disappears
- [x] With Move, click a part of a photo that its cut-out hides → it selects what's underneath, not the hidden photo

**The tool bar and version (toolbar-no-wrap, version-in-title)**

- [x] With Scissors active, make the window just under 1260 px wide, then as narrow as it goes → the tools become icons, the app name disappears at the narrowest, and every Scissors option is fully visible on one line
- [x] Look at the right end of the status bar → it shows the version and build (`v<version> · dev-…`); hovering shows the full name and version
