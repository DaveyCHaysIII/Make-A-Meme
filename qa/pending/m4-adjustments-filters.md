# QA: M4 Adjustments and filters  (PR #36, review fixes in PR #<fixes>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

Open a large colourful photo (4000 px or more on a side if you have one) and a sticker with a
transparent background (a cut-out PNG, or cut one out with Scissors). Select the photo layer.
The new controls are in the Properties section of the Layers panel, under **Adjust** and
**Filters**. Scroll the Properties section if it doesn't all fit.

- [ ] Drag **Bright** right, then left → the photo gets lighter, then darker, smoothly while you drag, with no lag even on the big photo
- [ ] Drag **Contrast** right, then left → colours get punchier, then flatter and greyer
- [ ] Drag **Satur.** to 0% → the photo turns grey; to 200% → colours are much stronger
- [ ] Drag **Hue** → colours rotate round the colour wheel (skin goes green or blue); greys and whites stay grey and white
- [ ] Tick **Black & white** → the photo is grey, and the Satur. slider is greyed out; untick it → colour comes back as before
- [ ] Press **Ctrl+Z** once after a slider drag → only that drag is undone (one undo step per drag, not per tiny move)
- [ ] Click **Reset** next to Adjust → the photo looks exactly as it did when you placed it; Ctrl+Z brings the adjustments back
- [ ] Place the photo again from the Files panel → the new layer has no adjustments (they never change the file or its pixels)
- [ ] Click **Deep fry** → the photo looks deep-fried: oversaturated, harsh, orange-ish, grainy and blocky. The Fry slider shows 100% and JPEG 40%
- [ ] Drag the **JPEG** slider ("needs more JPEG") up to 100% → blocky JPEG artifacts get worse; the picture catches up a moment after you stop if the photo is big, and the app doesn't freeze meanwhile
- [ ] Put JPEG on the sticker with the transparent background → the artifacts stay inside the sticker; its edges and the transparent area stay transparent (no black box)
- [ ] Drag **Poster** → fewer, flatter colour bands as you go left; at the far left it says "Off"
- [ ] Click **Reset** next to Filters → all three filters turn off
- [ ] Paint a stroke on a layer, put JPEG on it, then paint another stroke → you see each stroke as you paint it (the layer shows without JPEG meanwhile); a moment after you let go the JPEG look comes back, including on the new paint
- [ ] With JPEG on the big photo, paint a stroke on a *different* layer, then change the photo's JPEG amount → the photo's JPEG updates without waiting, and the stroke is smooth
- [ ] Duplicate an adjusted layer (Ctrl+J) → the copy has the same look and the same slider values
- [ ] Select another layer → the sliders show that layer's own values

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
- [ ] JPEG on the big photo → it still works (on Linux it may run on the main thread, so a short pause after you let go is OK; note how long)
