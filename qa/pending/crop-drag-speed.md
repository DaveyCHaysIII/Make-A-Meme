# QA: Crop frame stays quick when dragged past a big photo  (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

Use a big photo, about 4000 × 3000 or more (the bug was found on a 4148 × 3319 one). Keep
Task Manager open on the Details or Processes tab and watch the memory of
"Microsoft Edge WebView2".

- [ ] Open the photo, press **C** for the Crop tool and press **Ctrl+-** a few times so there is room around it → the frame sits around the photo
- [ ] Drag the bottom-right corner slowly out past the photo, a long way into the grey, then back in, for about 20 seconds → the frame follows the pointer smoothly the whole time; the area past the photo shows as transparent (checkerboard) inside the frame
- [ ] Watch WebView2's memory during and after that drag → it may step up a little as the frame goes out, but it doesn't keep climbing while you drag, and it stays well under 2 GB
- [ ] Do the same with the top-left corner, the left edge and the top edge → just as smooth; memory doesn't keep climbing
- [ ] Make the frame smaller than the photo, then drag inside it to move it out across the right edge and back → the move is smooth; memory doesn't keep climbing
- [ ] Release a drag with the frame past the photo, then press **Ctrl+C** and paste into Paint or another app → the copy is the frame's size, with the photo where it was and transparent (or white, in apps without transparency) where the frame was past it
- [ ] Press **Ctrl+Z** → the frame goes back to where it was before the last drag
- [ ] Press **V** for the Move tool and drag the photo partly off the canvas and around → still smooth, and the part off the canvas still shows, darkened

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
