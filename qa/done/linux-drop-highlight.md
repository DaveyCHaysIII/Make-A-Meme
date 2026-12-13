# QA: Files panel highlight during a desktop drag on Linux  (PR #25)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases. Have a photo in a folder.

Tested on: Windows 10 Home, dev-cd93173

- [x] Drag a photo from Explorer over the Files panel and hold it there → the panel shows a dashed blue outline, as before; let go → the outline goes away and the photo is in the Files panel
- [x] Drag a photo over the Files panel, then away to the tool bar without letting go → the outline goes away

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: EndeavourOS, ThinkPad X1 Carbon 6th gen (Intel UHD 620), X11 or Wayland not checked, dev-ff3a8ee

- [x] Run the `.AppImage` and drag a photo from the file manager over the Files panel → the panel shows a dashed blue outline, the same as on Windows; let go → the outline goes away and the photo is added
- [x] Drag a photo over the Files panel, then onto the canvas without letting go → the outline moves from the panel to the canvas
- [x] Drag a photo over the Files panel, then out of the window → the outline goes away
