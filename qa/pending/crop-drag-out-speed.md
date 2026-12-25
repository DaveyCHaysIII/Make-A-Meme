# QA: crop frame dragged out past the canvas stays fast  (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

Use a big photo (about 4000 × 3000 or more), the one from the bug report if you have it.
Open Task Manager (Details tab) to watch `msedgewebview2.exe` memory.

- [ ] Open the photo, press C, and drag the bottom-right handle slowly out past the photo, well into the dark area, and back → the frame follows the pointer smoothly the whole way; WebView2 memory stays roughly where it was before the drag (no climb of hundreds of MB or GB)
- [ ] Drag the left and top edges out past the photo, then hold Shift and drag a corner out → smooth, memory steady; the area inside the frame past the photo shows the checkerboard
- [ ] Drag inside the frame to move it partly, then wholly, off the photo and back → smooth, memory steady
- [ ] Press Ctrl+Shift+F and repeat the first drag → the status bar's CPU time stays about the same as dragging the handle inside the photo
- [ ] With the Move tool (V), drag the photo half off the right edge; press C and drag the right handle out over it → the part of the photo past the canvas shows inside the frame, not darkened; Ctrl+C and paste into Paint → the paste includes that part of the photo, and transparent (white in Paint) where the frame has no photo
- [ ] Ctrl+Z after each drag → the frame goes back to where it was

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
