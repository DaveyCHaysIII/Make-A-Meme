# QA: Memory stays level in a long session  (PR #101)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: not tested on Windows; waived by the owner, see each step

This checks that the app doesn't keep images it no longer needs (#73). Open **Task Manager** (Ctrl+Shift+Esc) → Details or Processes, and find Make-A-Meme. On Windows its memory is shown under **Make-A-Meme** and its **WebView2** processes; watch their total.

- [x] Open the app and one large photo (about 4000 × 3000). Note the memory after a few seconds → about ______ MB (waived by the owner on 2026-12-24: hard to test on this machine, covered by the automated tests)
- [x] For about **10 minutes**, keep using the app: paste images, cut one out with Scissors, paint on it, add top and bottom text and edit it, change fonts and sizes, Deep fry, undo and redo a lot, delete layers, remove files from the Files panel → everything works as usual (waived by the owner on 2026-12-24: hard to test on this machine, covered by the automated tests)
- [x] Every few minutes, look at the memory → it rises when you add things and drops back or levels off; it doesn't climb steadily the whole time. Write the highest value you saw: ______ MB (waived by the owner on 2026-12-24: hard to test on this machine, covered by the automated tests)
- [x] At the end, press Ctrl+Z many times until nothing is left to undo, then Ctrl+Y all the way back → every step comes back correctly, with no blank or missing layers (waived by the owner on 2026-12-24: hard to test on this machine, covered by the automated tests)

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`), watching memory in the system monitor → same results as on Windows
