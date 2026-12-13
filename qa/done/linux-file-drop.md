# QA: Drag-and-drop: from the desktop (including Linux) and inside the app  (PR #24)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases. Have two photos in a folder.

Tested on: Windows 10 Home, dev-cd93173

- [x] Drag a photo from Explorer onto the empty canvas → it opens as the canvas, as before
- [x] Drag a second photo from Explorer onto the canvas → it's placed as a new layer where you let go
- [x] Drag a photo from Explorer onto the Files panel → it's added to the Files panel
- [x] In a web browser, drag a link from a page onto MemeForge and let go → nothing happens; MemeForge stays as it was (before, this could replace the whole app with the page). Dragging an image from a page imports it into the Files panel, because the browser hands it over as a file
- [x] Drag an entry from the Files panel onto the canvas → a small thumbnail follows the pointer, outlined when over the canvas; let go → the image is placed as a layer where you let go
- [x] Start that drag again and press **Esc** before letting go → the thumbnail disappears and nothing is added
- [x] Start that drag again, move the pointer outside the MemeForge window, let go there, then move back over the canvas → the thumbnail is gone and nothing is added
- [x] With two or more layers, drag a layer row up or down in the Layers panel → the row under the pointer is highlighted; let go → the layer moves there. Clicking the eye button or double-clicking a name to rename still works

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: EndeavourOS, ThinkPad X1 Carbon 6th gen (Intel UHD 620), X11 or Wayland not checked, dev-a794f2b

- [x] Run the `.AppImage` and drag a photo from the file manager onto the empty canvas → it opens as the canvas; the app is not replaced by the bare image
- [x] Drag a second photo onto the canvas → it's placed as a new layer where you let go; while dragging over the canvas, the drop highlight shows
- [x] Drag a photo onto the Files panel → it's added to the Files panel
- [x] Drag an entry from the Files panel onto the canvas → it's placed as a layer (dragging inside the app still works)
- [x] With two layers, drag one above the other in the Layers panel → their order changes
- [x] If your display is scaled (for example 150% or 200%): drag a photo onto the right-hand side of the canvas → it lands where you let go, not up and to the left of it
- [x] Drag a file that isn't an image (a .txt or .pdf) onto the window → a message says it couldn't be opened, and the app stays as it was

Note: on dev-a794f2b the Files panel didn't show its drop highlight during a desktop drag (Windows does). The drop still worked. Fixed in PR #25.
