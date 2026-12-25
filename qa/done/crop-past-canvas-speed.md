# QA: Dragging the crop frame past a big picture stays quick  (PR #116)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: Windows, dev-e3b446a

Use the same big photo as when you found the slowdown (about 4000 × 3000 or larger), and keep Task Manager open on the Processes tab.

- [x] Open the photo, press **Ctrl+0**, press **C**, and drag the bottom-right bracket slowly out past the photo into the empty area, then around in circles out there for about 10 seconds → the frame follows the mouse smoothly, about as quickly as when you drag it inside the photo
- [x] Drag the bottom bracket up and down by about 100 pixels every half second, **back and forth across the photo's bottom edge** (in and out of the empty area), for about 20 seconds → memory stays level, instead of climbing to several GB (this is what still failed on `dev-f8a53ea`; fixed in PR #117)
- [x] Watch **Make-A-Meme** in Task Manager while you do that → its memory may jump once or twice, then stays level; it doesn't keep climbing (before the fix it reached about 6.6 GB)
- [x] Press **Ctrl+Shift+F** and drag the frame out past the photo again → the readout stays around the same fps as dragging inside the photo (owner: down to about 46 fps at worst, GPU under 1.7 ms)
- [x] Make a new transparent 1920 × 1080 canvas (Ctrl+N, Create), press C and drag the frame out past it → just as smooth, and memory stays level
- [x] Drag a layer with the Move tool partly off a big photo and back → still smooth (the same fix covers layers off the canvas)

Owner's note: memory usually stayed around 880 MB while dragging, sometimes jumping to about 2 GB; the worst after several minutes of fast dragging past the photo was about 2.9 GB (it reached 6–7 GB in seconds before the fix).

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
