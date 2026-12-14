# QA: UI polish: type exact values, Alt hint  (PR #43)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: Windows 10 Home, dev-c8cda50

Open any photo and select its layer. The numbers are the ones to the right of each slider:
Opacity, every **Adjust** and **Filters** slider, and Size, Hard and Opacity/Strength in the
tool bar when the Brush (B) or Eraser (E) is on.

- [x] Hover the number next to Opacity → it gets a dotted underline and a text cursor
- [x] Click it → it turns into a text box with the value selected
- [x] Type `50` and press Enter → Opacity reads 50% and the layer is half see-through
- [x] Press Ctrl+Z once → Opacity is back to 100% (typing a value is one undo step)
- [x] Click the Hue number, type `-90°` (or `-90`), press Enter → Hue reads -90° and the colours shift
- [x] Click the Saturation number, type `900`, press Enter → it stops at the top of the range (200%)
- [x] Click the Brightness number, type `25`, then click somewhere else → the value is applied (25)
- [x] Click the Contrast number, press ↑ a few times, then Shift+↑ → the number goes up by 1, then by 10, and the picture changes as you go; press Escape → it goes back to what it was before you clicked
- [x] Click a number, type `abc`, press Enter → the old value comes back and nothing changes
- [x] Click a number, type `b`, `e` or `v` → the letter goes in the box; the tool doesn't change
- [x] Click the Posterize number, type `off`, press Enter → it reads Off. Do the same for JPEG → Off
- [x] Press B. Click the Size number, type `3`, press Enter → the brush is 3 px (the outline on the canvas is tiny) and the slider moved to match
- [x] Type `0` in Size → it stops at 1px. Type `40%` in Hard → Hard reads 40%
- [x] With the Brush on, hold Alt → a "Pick colour" badge appears just under the right end of the tool bar; let go → it goes away. Nothing in the tool bar moves
- [x] Press E (Eraser) and hold Alt → the badge says "Restoring"; Alt-drag over erased pixels still brings them back
- [x] Hold Alt, Alt+Tab to another window and back → the badge isn't stuck on
- [x] Make the window narrow (about 800 px wide) with the Brush on → the tool bar settings still fit on one line

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: EndeavourOS (rolling), ThinkPad X1 Carbon 6th gen (Intel UHD 620), KDE Plasma on Wayland, `.AppImage` from dev-c8cda50; no WebKit workaround needed

Note: after using sliders for a while, V/S/B/E and [ ] sometimes stopped working. Not caused by this feature (a slider kept the keyboard focus); fixed in #47, QA in `qa/pending/shortcut-focus.md`.

- [x] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
