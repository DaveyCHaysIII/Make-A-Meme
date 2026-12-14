# QA: M4 Adjustments and filters  (PR #36, review fixes in PR #38)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: Windows 10 Home, dev-74ef741

Open a large colourful photo (4000 px or more on a side if you have one) and an image with
transparency (a PNG with no background, or cut one out with Scissors). Select the photo layer.
The new controls are in the Properties section of the Layers panel, under **Adjust** and
**Filters**. Scroll the Properties section if it doesn't all fit.

- [x] Drag **Bright** right, then left → the photo gets lighter, then darker, smoothly while you drag, with no lag even on the big photo
- [x] Drag **Contrast** right, then left → colours get punchier, then flatter and greyer
- [x] Drag **Satur.** to 0% → the photo turns grey; to 200% → colours are much stronger
- [x] Drag **Hue** → colours rotate round the colour wheel (skin goes green or blue); greys and whites stay grey and white
- [x] Tick **Black & white** → the photo is grey, and the Satur. slider is greyed out; untick it → colour comes back as before
- [x] Press **Ctrl+Z** once after a slider drag → only that drag is undone (one undo step per drag, not per tiny move)
- [x] Click **Reset** next to Adjust → the photo looks exactly as it did when you placed it; Ctrl+Z brings the adjustments back
- [x] Place the photo again from the Files panel → the new layer has no adjustments (they never change the file or its pixels)
- [x] Click **Deep fry** → the photo looks deep-fried: oversaturated, harsh, orange-ish, grainy and blocky. The Fry slider shows 100% and JPEG 40%
- [x] Drag the **JPEG** slider ("needs more JPEG") up to 100% → blocky JPEG artifacts get worse; the picture catches up a moment after you stop if the photo is big, and the app doesn't freeze meanwhile
- [x] Put JPEG on the image with transparency (the PNG with no background) → the artifacts stay inside the image; its edges and the transparent area stay transparent (no black box)
- [x] Drag **Poster** → fewer, flatter colour bands as you go left; at the far left it says "Off"
- [x] Click **Reset** next to Filters → all three filters turn off
- [x] Paint a stroke on a layer, put JPEG on it, then paint another stroke → you see each stroke as you paint it (the layer shows without JPEG meanwhile); a moment after you let go the JPEG look comes back, including on the new paint
- [x] With JPEG on the big photo, paint a stroke on a *different* layer, then change the photo's JPEG amount → the photo's JPEG updates without waiting, and the stroke is smooth
- [x] Duplicate an adjusted layer (Ctrl+J) → the copy has the same look and the same slider values
- [x] Select another layer → the sliders show that layer's own values

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: EndeavourOS (rolling), ThinkPad X1 Carbon 6th gen (Intel UHD 620), KDE Plasma on Wayland, `.AppImage` from dev-c8cda50; no WebKit workaround needed

- [x] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
- [x] JPEG on the big photo → it still works (on Linux it may run on the main thread, so a short pause after you let go is OK; note how long): about 3–5 s on the same 4K photo as on Windows
