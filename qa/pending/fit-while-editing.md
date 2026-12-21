# QA: Ctrl+0 and Ctrl+1 work while editing text  (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

- [ ] Open an image, press T, click on it and type a few words. Without pressing Escape, press Ctrl+1 → the view shows 100% (the status bar says 100%), the text box is still open, and your words are unchanged
- [ ] Still typing, press Ctrl+0 → the whole canvas fits the window again, the text box stays over the text, and no "0" or "1" was typed
- [ ] Keep typing, then press Escape → the text layer has everything you typed
- [ ] Paste a long text (about 2,000 characters) into a new text near the bottom of the image, and watch the view while it appears → note whether the view moves or scrolls by itself. If it does, write down what you did here; it's the bug #84 asks to find. Then press Ctrl+0 → the canvas is back in view
- [ ] While editing, click the status bar's Fit and 100% buttons → they do the same as Ctrl+0 and Ctrl+1

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
