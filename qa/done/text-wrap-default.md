# QA: Clicked text wraps at the image's width  (PR #75)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: Windows, dev-41f3568

Copy a long piece of text first (a paragraph of 300–500 characters from any web page or document).

- [x] Open or paste an image, press T, click in the middle of the image and paste the long text with Ctrl+V → it wraps into several lines inside the image's left and right edges, not one long line running off the image
- [x] Press Escape, then select the text with the Move tool (V) → the handles sit just inside the image's edges, close enough to grab
- [x] Press T, click near the left edge of the image and type a sentence long enough to cross the middle → the text slides right as it grows, so it never runs off the left edge, and wraps once it reaches the image's full width
- [x] Press T, click and type one short word → the box is only as wide as the word, not the whole image
- [x] With the Move tool, drag the right side handle of the long text to the left → it re-wraps to the narrower width and stays that width as you type more into it later
- [x] With the Move tool, drag a short text so it hangs half off the right edge, then click it with the Text tool and type a few more letters → it stays where you put it, hanging off the edge
- [x] Press Ctrl+Z until the texts are gone, then Ctrl+Y → each text comes back as it was, wrapped the same way
- [x] Add Top text with the preset button and type a long caption → it still wraps across the full width at the top, as before
- [x] Paste the long text again and press Ctrl+Shift+C, then paste into Paint or Discord → the copied image shows the text wrapped the same as on the canvas

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: EndeavourOS, ThinkPad X1 Carbon 6th gen (Intel UHD 620), Wayland, dev build of 2026-12-21

- [x] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
