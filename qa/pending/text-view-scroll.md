# QA: A long text doesn't scroll the canvas area  (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

- [ ] Open an image and press Ctrl+0. Press T, click near the bottom of the image, and paste a long text (about 2,000 characters, with line breaks) → the image stays where it was; the view doesn't jump down to follow the text, even though the text runs off the bottom of the window
- [ ] Still editing, press Ctrl+0 → the whole image fits the window, centred, the same as before you started typing (not centred on the text box)
- [ ] Turn the crop frame on (Crop tool, drag an edge in), press T, click near the bottom of the frame and paste the long text again, then press Ctrl+0 → the crop frame fits the window, centred
- [ ] Press Escape, then use the Move tool to drag the text layer up into view → the text is all there, and the picture and its handles line up

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
