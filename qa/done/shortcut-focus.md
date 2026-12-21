# QA: tool keys and [ ] keep working after using a slider  (PR #47)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: Windows 10 Home, dev-8469023

Found in Linux QA: after dragging a slider or ticking a checkbox, V, S, B, E and [ ] sometimes
stopped working until you clicked elsewhere. The slider kept the keyboard focus and took
every key. Open any photo and select its layer first.

- [x] Drag the **Hue** slider, then (without clicking anything else) press **E** → the Eraser is selected
- [x] Tick **B&W**, then press **B** → the Brush is selected
- [x] Pick a **Blend** mode from the dropdown, then press **V** → the Move tool is selected, and the blend mode didn't change
- [x] With the Brush on, drag the **Size** slider, then press **]** and **[** → the size goes up and down; press **S** → Scissors is selected
- [x] Click the Hue slider (so it has focus), then press → → the slider moves by one, and the layer doesn't move
- [x] With the Hue slider focused, press **Delete** → nothing is deleted
- [x] Click the Hue slider, then click a layer row in the Layers panel and press **Delete** → that layer is deleted (the slider let go of the keyboard)
- [x] Click the Hue slider, then hold **Space** over the canvas and drag → the view pans
- [x] With the Blend dropdown focused, press **M** → it picks Multiply (letters that aren't tool keys still pick a mode by name)
- [x] Use sliders for a while, as you did in QA, then try V, S, B, E, [ and ] → they always work
- [x] Ctrl+Z, Ctrl+O and the other Ctrl shortcuts still work right after using a slider → same as before

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: EndeavourOS, ThinkPad X1 Carbon 6th gen (Intel UHD 620), Wayland, dev build of 2026-12-21

- [x] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
- [x] Drag a slider, then click the canvas or a layer row, then press a tool key or Delete → it works (the Linux web view may not take focus away from a slider on its own; the app now does)
