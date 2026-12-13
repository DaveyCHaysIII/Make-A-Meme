# QA: Remove files with Delete; drop desktop photos on the Layers panel  (PR #28)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases. Have three photos in a folder.

Tested on: Windows 10 Home, dev-ff3a8ee

- [x] Open two photos (Ctrl+O). Click the second one in the Files panel → it's highlighted like a selected layer, and no layer is selected
- [x] Press **Delete** → it disappears from the Files panel; the canvas and the Layers panel don't change
- [x] Double-click the remaining file to place it again, click it in the Files panel, and press **Backspace** → it's removed from Files; the layers placed from it stay on the canvas, and Ctrl+Z / Ctrl+Y still undo and redo placing them
- [x] Click a file, then click a layer row, then press **Delete** → the layer is deleted, not the file
- [x] Drag a file from the Files panel onto the canvas → after you let go, the new layer is selected (handles around it)
- [x] Drag a photo from Explorer over the Layers panel and hold it → the panel shows the dashed blue outline; let go → the outline goes away, and the photo appears in the Files panel, as a new layer in the Layers panel, and in the middle of the canvas
- [x] Drag a photo from Explorer over the Layers panel, then onto the tool bar without letting go → the outline goes away; let go there → it's only added to the Files panel

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: EndeavourOS, ThinkPad X1 Carbon 6th gen (Intel UHD 620), X11 or Wayland not checked, dev-ff3a8ee

- [x] Click a file in the Files panel and press **Delete** → it's removed from Files; the layers don't change
- [x] Drag a photo from the file manager over the Layers panel → the panel shows the dashed blue outline; let go → it's added to Files, Layers and the middle of the canvas
