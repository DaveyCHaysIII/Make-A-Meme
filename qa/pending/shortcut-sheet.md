# QA: Shortcut sheet  (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

- [ ] Open the app and press **?** (Shift+/) → a "Keyboard shortcuts" sheet appears over the app, listing the tool keys (V, S, B, E, T, I) and every other shortcut, including Ctrl+0 "Fit to window"
- [ ] Press **B** while the sheet is open → nothing changes behind it (the Move tool stays selected). Press **Escape** → the sheet closes
- [ ] Press **F1** → the sheet opens; press **F1** again → it closes, and no Windows help window appears
- [ ] Click **Shortcuts** at the right of the status bar, next to the version → the sheet opens. Click **Close** → it closes. Open it again and click the dark area outside it → it closes
- [ ] Make the window small (about 1000 × 640) and open the sheet → all of it fits in the window; nothing is cut off (if the window is very short, the sheet scrolls)
- [ ] Press T, click an image, and type `why?` → the text gets the question mark and the sheet doesn't open
- [ ] Try a few shortcuts from the sheet (Ctrl+0, Ctrl+1, Tab, Ctrl+J) → each does what the sheet says

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
