# QA: The crop frame has its own look  (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

- [ ] Open a photo and press **C** → the crop frame is a **white** line with white L-shaped brackets at the corners and short white bars in the middle of each edge (no blue squares)
- [ ] Press **V** and click the photo → the Move tool's box is still blue with square handles and the rotate knob; press **C** → only the white frame shows, never both
- [ ] In the Crop tool, drag each corner bracket and each edge bar → each resizes the frame exactly as before; dragging inside the frame still moves it, and Shift still keeps a corner's shape
- [ ] Click the **grid** button in the tool bar (between the eye and Reset) → two lines each way split the frame into thirds; drag an edge → the grid follows the frame; click it again → the grid goes away
- [ ] Turn the grid on, close the app and open it again, then press C → the grid is still on
- [ ] Make a new transparent canvas (Ctrl+N, Create) and press C → the white frame and brackets are still easy to see on the checkerboard; open a very light photo (a white background) → the same
- [ ] Turn the frame off with the eye → the white line is dashed, as before

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
