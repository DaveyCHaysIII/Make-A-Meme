# QA: Crop frame dragged past the image stays fast  (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

- [ ] Open a large photo (about 4000 × 3000 or bigger), press C, and drag the bottom-right corner of the frame well out past the photo into the transparent area, then back in, several times → the frame follows the pointer smoothly the whole way; no slowdown once it's past the photo
- [ ] Do the same with the top-left corner, an edge handle, and by dragging inside the frame to move it out past a corner → just as smooth
- [ ] While doing the drags above, watch Task Manager (Details tab, the `msedgewebview2.exe` processes) → memory stays about level; it doesn't climb by gigabytes
- [ ] Press Ctrl+Shift+F and drag the frame out past the photo → the frame timing in the status bar stays about the same as for a drag inside the photo
- [ ] With the frame past the photo, look at the part of the frame beyond the photo → it shows the checkerboard (transparent), as before
- [ ] Move a layer so it hangs far off the canvas (more than half the canvas away), then drag the frame out over it → the layer appears inside the frame as it reaches it, and Copy (Ctrl+C) pasted elsewhere includes it
- [ ] Drag the frame out past the photo and press Ctrl+C, paste into Paint → the pasted image is the frame's size, with the area past the photo transparent (white in Paint)

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
