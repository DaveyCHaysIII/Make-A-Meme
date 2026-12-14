# QA: tool keys and [ ] keep working after using a slider  (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

Found in Linux QA: after dragging a slider or ticking a checkbox, V, S, B, E and [ ] sometimes
stopped working until you clicked elsewhere. The slider kept the keyboard focus and took
every key. Open any photo and select its layer first.

- [ ] Drag the **Hue** slider, then (without clicking anything else) press **E** → the Eraser is selected
- [ ] Tick **B&W**, then press **B** → the Brush is selected
- [ ] Pick a **Blend** mode from the dropdown, then press **V** → the Move tool is selected, and the blend mode didn't change
- [ ] With the Brush on, drag the **Size** slider, then press **]** and **[** → the size goes up and down; press **S** → Scissors is selected
- [ ] Click the Hue slider (so it has focus), then press → → the slider moves by one, and the layer doesn't move
- [ ] With the Hue slider focused, press **Delete** → nothing is deleted
- [ ] Click the Hue slider, then click a layer row in the Layers panel and press **Delete** → that layer is deleted (the slider let go of the keyboard)
- [ ] Click the Hue slider, then hold **Space** over the canvas and drag → the view pans
- [ ] With the Blend dropdown focused, press **M** → it picks Multiply (letters that aren't tool keys still pick a mode by name)
- [ ] Use sliders for a while, as you did in QA, then try V, S, B, E, [ and ] → they always work
- [ ] Ctrl+Z, Ctrl+O and the other Ctrl shortcuts still work right after using a slider → same as before

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
- [ ] Drag a slider, then click the canvas or a layer row, then press a tool key or Delete → it works (the Linux web view may not take focus away from a slider on its own; the app now does)
