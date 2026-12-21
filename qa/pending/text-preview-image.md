# QA: One image per text edit  (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

Typing text now redraws one image per edit instead of making a new one per keystroke (#73). Nothing should look different; these steps check that text still behaves as before.

- [ ] Open a photo, press T, click and type a long sentence quickly → every letter appears as you type, with no lag or flicker
- [ ] Press Escape, then Ctrl+Z → the text is gone. Ctrl+Y → it is back, exactly as typed
- [ ] Double-click the text with the Move tool, add a few words, press Escape → the new words show. Ctrl+Z → the text is back to before the edit; Ctrl+Y → the edit is back
- [ ] Select the text, drag its bottom-right corner handle slowly → the text grows sharp (not blurry) while you drag. Release, then Ctrl+Z → it goes back to its old size in one step
- [ ] With the text selected, change the font size and the font in the tool bar → the text redraws each time; Ctrl+Z undoes each change
- [ ] Select the text, set the **JPEG** filter in Properties to about 80%. Double-click it with the Move tool, type more words, press Escape → after a moment the JPEG look covers the whole new text, not only the old part or a stretched copy of it
- [ ] Press T, click **Top text** in the tool bar, type, then click outside it → the caption stays; Ctrl+Z removes it

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
