# QA: Paste, copy and save (M6)  (PR #67)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: Windows, dev-e9bef31

You need a photo, a PNG with a transparent background (a logo or cut-out), and a few apps to
paste into: Paint, Discord (or Slack/Teams) and a browser.

**Pasting**

- [x] Start the app with an empty canvas. In a browser, right-click a picture → Copy image. In the app press **Ctrl+V** → the picture becomes the canvas; the Files panel shows `Pasted image`; the status bar says "Pasted an image"
- [x] Press **Win+Shift+S**, snip part of the screen, then Ctrl+V in the app → the snip is placed as a new layer, centred and selected. Ctrl+Z → it goes away in one step
- [x] Copy the transparent PNG from Explorer (select the file, Ctrl+C), then Ctrl+V in the app → it's added to the Files panel under its file name and placed as a layer; its transparent areas stay transparent
- [x] Copy two image files in Explorer, Ctrl+V → both are placed; the status bar says "Pasted 2 images"
- [x] Copy a paragraph of text from anywhere, then Ctrl+V on the canvas → nothing happens: no layer, no text appears
- [x] Press **T**, click the photo to start a text, then Ctrl+V → the copied text is typed into the text box
- [x] Copy a non-image file (a .txt) in Explorer, Ctrl+V → nothing is placed; the status bar says "Couldn't open: notes.txt" (with its name)

**Copying**

- [x] Make a meme with a caption and a second layer, with the layer selected (handles showing). Press **Ctrl+C** → the status bar says "Copied the meme (W × H)" at the canvas size
- [x] Paste into Paint → exactly the finished meme at full size: no selection handles, no checkerboard, no grey surround
- [x] Paste into Discord (or Slack/Teams) and into a Word or Google Docs document → the same image arrives
- [x] Press **Ctrl+Shift+C** and paste into Paint → the same finished meme
- [x] Make a meme whose canvas has transparent areas, Ctrl+C, paste into Word or PowerPoint → the transparent areas stay transparent (Paint shows them white; that's Paint)
- [x] Copy with the **Copy** link in the status bar → same as Ctrl+C
- [x] Copy a meme, close the app, paste into Paint → the meme still pastes (Windows keeps it)

**Saving**

- [x] Press **Ctrl+S** → the Windows Save dialog opens, titled "Save the meme", suggesting `meme.png`, with PNG and JPEG in the type list
- [x] Save as `test.png` → the status bar says "Saved test.png"; the file opens in the Photos app and looks exactly like the canvas, without handles or checkerboard; transparent areas stay transparent
- [x] Ctrl+S again, choose JPEG in the type list (or type `test.jpg`) → a JPEG is saved; transparent areas are white in it
- [x] Ctrl+S, type a name with no extension (`plain`) → `plain.png` is saved
- [x] Ctrl+S, then Cancel → nothing is saved and no message about saving appears
- [x] Save over an existing file → Windows asks to replace it; Yes replaces it
- [x] Use the **Save…** link in the status bar → same as Ctrl+S
- [x] Switch the keyboard to another layout (add Russian in Windows settings, Win+Space), then Ctrl+C, Ctrl+V and Ctrl+S → they work as on the English layout
- [x] Open a large photo (4K or bigger), Ctrl+C and Ctrl+S → each finishes in well under a second; the app doesn't freeze while it works

**Empty canvas**

- [x] With an empty canvas, press Ctrl+C and Ctrl+S → the status bar says there's nothing to copy (or save) yet; no dialog opens. The Copy and Save… links aren't shown

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: EndeavourOS, ThinkPad X1 Carbon 6th gen (Intel UHD 620), Wayland, dev build of 2026-12-21

- [x] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows. Use the file manager (Files/Nautilus, Dolphin) where the steps say Explorer, the screenshot tool where they say Win+Shift+S, and GIMP or LibreOffice where they say Paint/Word
- [ ] On **X11**: copy a meme, paste into GIMP and into Discord → the finished meme arrives
- [x] On **Wayland**: copy a meme, paste into GIMP and into Discord → the finished meme arrives
- [x] Copy a meme, then (with the app still open) paste it twice in other apps a minute apart → it pastes both times (on Linux the app serves the clipboard while it's open)
- [x] In the file manager, copy an image file, then Ctrl+V in the app → it's placed as a layer under its file name
- [x] Save as `twice` (no extension), then Ctrl+S and type `twice` again → the app asks whether to replace `twice.png`; Cancel keeps the old file, Replace overwrites it
