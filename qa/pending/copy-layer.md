# QA: Ctrl+C copies the selected layer  (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

Open a photo and add a text layer ("TOP TEXT"), then click the text layer in the Layers panel.

- [ ] Press **Ctrl+C** → the status bar says "Copied the layer (… × …)", with a size about as big as the text, not the whole picture
- [ ] Press **Ctrl+V** → a new layer "TOP TEXT copy" appears above it in the Layers panel, 10 px down and right of the original, and is selected. Nothing new appears in the Files panel
- [ ] Double-click the pasted text → you can edit it as text (it's a real text layer, not a picture of one)
- [ ] Press **Ctrl+V** twice more → two more copies, each 10 px further down and right
- [ ] Press **Ctrl+Z** → the last pasted copy goes away
- [ ] Select the photo layer, use **Scissors** to cut part of it out, then **Ctrl+C** and **Ctrl+V** → the pasted copy has the same cut-out
- [ ] With the text layer selected, press **Ctrl+C**, then paste into Discord, Paint or a browser → you get a picture of just the text, with a transparent (or, in Paint, white) background, not the whole meme
- [ ] Press **Ctrl+C** on the text layer, then copy any picture in another app (a screenshot with Win+Shift+S), then **Ctrl+V** in Make-A-Meme → the screenshot is pasted as an image (it shows up in the Files panel), not the text layer
- [ ] Press **Ctrl+Shift+C** with a layer selected, then paste into Discord or Paint → you get the whole meme, and the status bar said "Copied the meme"
- [ ] Click **Copy** in the status bar → the whole meme is copied too
- [ ] With the **Move** tool, click the grey area outside the picture so no layer is selected (no row is highlighted in the Layers panel), then **Ctrl+C** → the status bar says "Copied the meme"
- [ ] Press **?** → the shortcut sheet lists Ctrl+C ("Copy the selected layer") and Ctrl+Shift+C ("Copy the finished meme") on separate lines

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
