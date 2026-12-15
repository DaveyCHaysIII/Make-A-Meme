# QA: Text layers, captions and fonts (M5)  (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

Open any photo first (Ctrl+O).

### Typing text

- [ ] Press **T**, click on the photo and type `hello` → white text with a black outline appears where you clicked, letter by letter as you type
- [ ] While typing, press V, S, B, E, Delete and [ ] → they type into the text (or delete a letter); the tool stays Text and no layer is deleted
- [ ] Press Enter and type a second line, then press **Escape** → editing ends; the Layers panel shows a layer named `hello`
- [ ] Ctrl+Z once → the whole text layer goes away in one step. Ctrl+Y → it comes back
- [ ] With the Text tool, click empty canvas and click again elsewhere without typing → no empty layer is left behind
- [ ] Click the text with the Text tool → you're editing it again, with the caret in the text; click outside it → editing ends
- [ ] Press **V**, double-click the text → you're editing it again. Select all its text, type something new, Escape, then Ctrl+Z → the old text is back, in one step
- [ ] Edit a text, delete all of it and press Escape → the layer is removed; Ctrl+Z brings it back
- [ ] While editing, drag-select a few letters → the selection highlight sits exactly on the drawn letters, at any zoom (try zooming in with the mouse wheel first)

### Captions

- [ ] With the Text tool, click **Top text** and type a long sentence → a caption across the top of the photo, centred, white Anton with a black outline. It wraps onto more lines inside the photo's width and grows downwards; the font doesn't shrink
- [ ] Click **Bottom text** and type → a caption along the bottom that grows upwards as it wraps
- [ ] Try both on a tall (portrait) and a wide photo → the captions fit each photo, sized to it

### Changing text

- [ ] Select a text layer with the Text tool. Click the size number, type `120`, Enter → the text gets bigger, still sharp. Ctrl+Z → back to the old size
- [ ] Change the text colour and outline colour with the two colour boxes → the text changes; each change is one Ctrl+Z
- [ ] Click the outline width, type `off` → no outline. Type `20` → a thick, rounded outline
- [ ] Click the alignment button → the lines align left, then right, then centred again
- [ ] Press **V** and drag a text layer's corner handle outwards → the text grows; when you let go it is redrawn sharp at the new size (not blurry or stretched), and the opposite corner stays put
- [ ] Drag a caption's left or right side handle inwards → the lines re-wrap to the narrower box, the letters keep their size. A text layer has no top or bottom handles
- [ ] Rotate and flip a text layer with the Move tool → it rotates and flips like an image; double-click it → the text box being edited is rotated and flipped to match
- [ ] With a text layer selected, move the Hue slider and try Deep fry and JPEG in Properties → they work on the text like on a photo
- [ ] With a text layer selected, paint with the **Brush** → the paint goes on a new Paint layer; the text layer is unchanged
- [ ] With a text layer selected, try the **Eraser** and **Scissors** → each says it doesn't work on text layers yet

### Fonts

- [ ] Start the app → it opens as fast as before (no font loading pause)
- [ ] With the Text tool, click the font button (it says **Anton**) → a list of your installed fonts, each name written in its own font. Scroll quickly through it → it stays smooth
- [ ] Type `imp` in the search box → the list narrows; **Impact** is listed. Pick it → the text changes to Impact
- [ ] Download Creepster from Google Fonts (https://fonts.google.com/specimen/Creepster), and with MemeForge still open, right-click the .ttf → **Install** (just for you, no admin)
- [ ] Open the font list again (or press its refresh button) → **Creepster** is listed. Pick it → the selected text turns into dripping horror letters
- [ ] The first time a font is used, if it takes a moment, the status bar says "Loading font…" briefly → then the text shows in that font (it's fine if it's too quick to see)
- [ ] Uninstall Creepster (Settings → Personalization → Fonts) while the app is open. Open the font list and close it again (Escape), then click the canvas with the Text tool and type, with Creepster still on the font button → the status bar and Properties say "Creepster isn't installed, showing Anton", and the text shows in Anton

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows, except Impact is usually not installed on Linux (skip that step)
- [ ] Install Creepster by copying the .ttf into `~/.local/share/fonts/` (or with your desktop's font manager) while the app is open, then refresh the font list → Creepster is listed and works
