# QA: Text too large to draw is refused, not crashed  (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

You need a long text on the clipboard: about 2,000 characters, for example a few paragraphs of lorem ipsum.

- [ ] Open a small image (about 500 × 400). Press T, set the size to **1000** in the tool bar, click the image and type `OK` → a huge "OK" appears as usual
- [ ] In the same box, paste the long text → nothing is pasted, the box still says "OK", and the status bar says "That text would be too large to draw. Make the font smaller or the text shorter". The app keeps working and doesn't freeze or go blank
- [ ] Type a few more letters → they appear while they still fit; once the text would be too large, a letter is refused with the same message
- [ ] Press Escape, then Ctrl+Z and Ctrl+Y → the text layer goes away and comes back with the last text that fit
- [ ] Select a text layer that has a lot of text (paste the long text at size 64), press T and set its size to **1000** → the size is refused with the same message and the text stays as it was. A smaller size (e.g. 100) still works
- [ ] Open a 4K image and repeat the test from your earlier char-limit QA: 3,000 characters at size 128 → it is still drawn, as before

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
