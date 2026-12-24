# QA: Speed on a 4K canvas  (PR #106)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: not tested on Windows; waived by the owner, see each step

The targets (SPEC): the app starts in under 1 second, everything you drag runs at 60 frames a second on a 4K canvas, and export takes under half a second. Frame timing (**Ctrl+Shift+F**) shows in the status bar how many frames a second are drawn while something moves (`fps`), and how long each frame takes on the CPU and the GPU. `GPU n/a` means your graphics driver can't time itself; then go by the fps. Please write the numbers you see on the lines.

- [x] Close the app, then start it with a stopwatch running → the window with its tool bar is ready in under about 1 second. Time: ______ s (waived by the owner on 2026-12-24: hard to test on this machine, covered by the automated tests)
- [x] Press Ctrl+N, set 3840 × 2160 and a white background, create it. Paste a large photo (Ctrl+V) and stretch it over the canvas; add Top text and Bottom text; paste a second picture and cut a shape out of it with Scissors → everything shows as usual (waived by the owner on 2026-12-24: hard to test on this machine, covered by the automated tests)
- [x] Press **Ctrl+Shift+F** → the status bar shows something like `idle · CPU 1.2 ms · GPU 3.4 ms`, and Ctrl+Shift+F is listed on the shortcut sheet (?) (waived by the owner on 2026-12-24: hard to test on this machine, covered by the automated tests)
- [x] With the Move tool, drag the cut-out picture around for a few seconds → it follows the mouse smoothly, and the status bar shows about **60 fps** (55 or more) while you drag. fps: ______ GPU: ______ ms (waived by the owner on 2026-12-24: hard to test on this machine, covered by the automated tests)
- [x] Select the photo and drag its **Saturation** slider back and forth → the photo changes smoothly, about 60 fps. fps: ______ (waived by the owner on 2026-12-24: hard to test on this machine, covered by the automated tests)
- [x] Double-click the Top text and type a few words quickly → every letter shows straight away, no stutter (waived by the owner on 2026-12-24: hard to test on this machine, covered by the automated tests)
- [x] With Scissors, drag a point of the cut-out shape → the cut-out follows smoothly, about 60 fps. fps: ______ (waived by the owner on 2026-12-24: hard to test on this machine, covered by the automated tests)
- [x] Paint a long stroke with the Brush on the photo → the stroke follows the mouse without lag; releasing causes no visible pause (waived by the owner on 2026-12-24: hard to test on this machine, covered by the automated tests)
- [x] Pan (Space+drag) and zoom (mouse wheel) → smooth, about 60 fps (waived by the owner on 2026-12-24: hard to test on this machine, covered by the automated tests)
- [x] Press Ctrl+S and save as PNG → the "Saved" message appears within about half a second, with no visible pause (waived by the owner on 2026-12-24: hard to test on this machine, covered by the automated tests)
- [x] Press Ctrl+Shift+F again → the frame timing is gone from the status bar (waived by the owner on 2026-12-24: hard to test on this machine, covered by the automated tests)

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows. fps while dragging: ______
