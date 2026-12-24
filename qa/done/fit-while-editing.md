# QA: Ctrl+0 and Ctrl+1 work while editing text  (PR #95)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: Windows, dev-bde8178

- [x] Open an image, press T, click on it and type a few words. Without pressing Escape, press Ctrl+1 → the view shows 100% (the status bar says 100%), the text box is still open, and your words are unchanged
- [x] Still typing, press Ctrl+0 → the whole canvas fits the window again, the text box stays over the text, and no "0" or "1" was typed
- [x] Keep typing, then press Escape → the text layer has everything you typed
- [x] Paste a long text (about 2,000 characters) into a new text near the bottom of the image, and watch the view while it appears → note whether the view moves or scrolls by itself. If it does, write down what you did here; it's the bug #84 asks to find. Then press Ctrl+0 → the canvas is back in view
  - Failed on dev-bde8178: the view scrolled down to follow the text, and Ctrl+0 then centred on the text box. Fixed in PR #108; retested by `qa/done/text-view-scroll.md`, passed on dev-23299f7
- [x] While editing, click the status bar's Fit and 100% buttons → they do the same as Ctrl+0 and Ctrl+1

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
