# QA: M3b Brush, Eraser and Eyedropper, and removing a file with its layers  (PR #34)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: Windows 10 Home, dev-74ef741

Open a large photo (4000 px or more on a side if you have one) and a smaller sticker image.

- [x] Press **B**. Move the mouse over the canvas → a round outline follows the mouse at the brush's size, and the tool bar shows Colour, Size, Hardness and Opacity
- [x] Press **]** a few times, then **[** → the Size value and the outline grow, then shrink
- [x] Select the photo layer and paint a fast squiggle → the line follows the mouse smoothly with no gaps or corners and no visible lag, even zoomed out on the big photo
- [x] Set Opacity to 50% and paint a stroke that crosses itself → the crossing is no darker than the rest of the stroke; a second stroke over it is darker
- [x] Set Hardness to 0 and paint → soft edges; at 100% → crisp edges
- [x] Click the Colour box and choose a colour → the next stroke uses it
- [x] Hold **Alt** and click a spot on the photo → the Colour box takes that spot's colour, and nothing is painted
- [x] Press **I** and click another spot → same: the colour is picked
- [x] Press **Ctrl+Z** → only the last stroke disappears; **Ctrl+Y** brings it back
- [x] Place the photo a second time from the Files panel → the new layer shows the photo without any paint (painting never changes the file)
- [x] Click an empty spot of the canvas with the Move tool so no layer is selected, press **B** and paint → a new layer named "Paint" appears on top and is selected; Ctrl+Z removes it
- [x] Rotate and scale a layer with the Move tool, then paint on it → the brush stays round and the same size on screen
- [x] Press **E** and erase across the photo → the layer below (or the checkerboard) shows through; Strength 30% erases partly
- [x] Hold **Alt** and drag over what you erased → it comes back
- [x] Cut out a shape with Scissors (with Feather), then use the Eraser to tidy its edge and Alt-drag to bring back a bit the Scissors cut away → both work, and the Scissors points still edit the cut-out
- [x] Use Scissors' **Crop to cut-out** on a layer you erased → the erased parts stay erased, in the same place
- [x] Press **Escape** during a stroke, before you let go → the stroke disappears and nothing goes into undo
- [x] Select the sticker in the Files panel (after placing it twice on the canvas) and press **Delete** → the file and both its layers disappear; the status bar says "Removed sticker and its 2 layers"
- [x] Press **Ctrl+Z** → the file and both layers come back, in the same places and the same stacking order
- [x] Switch back to Move (**V**) and Scissors (**S**) → they behave as before, and the brush outline is gone

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: EndeavourOS (rolling), ThinkPad X1 Carbon 6th gen (Intel UHD 620), KDE Plasma on Wayland, `.AppImage` from dev-c8cda50; no WebKit workaround needed

- [x] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
- [x] Alt-drag with the Eraser restores erased pixels instead of moving the window → if your desktop moves the window on Alt-drag, note it here: KDE Plasma did not move the window (many Linux desktops use Alt-drag to move windows; it can usually be changed in the window manager settings)
