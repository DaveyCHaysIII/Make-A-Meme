# QA: Text is limited to 3,000 characters  (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

You need two texts on the clipboard, one at a time:
- A **long** one, well over 3,000 characters: a log file or a big chunk of a web page.
- A **short** one of a few words.

- [ ] Open an image, press T, click on it, copy the long text and press Ctrl+V → nothing is pasted, and the status bar says "Not pasted: that text is N characters. Text is limited to 3,000 characters", with N about the length you copied
- [ ] In the same box, copy the short text and press Ctrl+V → it is pasted as usual
- [ ] Copy exactly 3,000 characters (for example from an online lorem ipsum generator set to 3,000 characters) and paste it into a new empty text → it is pasted in full, and the status bar says "Text is limited to 3,000 characters"
- [ ] Keep typing in that text → no more letters appear; Backspace still deletes, and you can type again once below the limit
- [ ] Press Ctrl+A in that full text, then paste the short text → the whole text is replaced by the short one
- [ ] Press Escape, then Ctrl+Z and Ctrl+Y → the text layer goes away and comes back as it was

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
