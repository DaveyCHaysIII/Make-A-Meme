# QA: Linux builds and optional Linux QA  (PR #20)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: Windows 10 Home, dev-5440f43

- [x] Open the newest dev build on the GitHub Releases page → it lists four files: a `.exe`, a `.msi`, a `.AppImage` and a `.deb`; the notes say Windows QA is required and Linux QA is optional
- [x] Install the `.exe` on Windows and start MemeForge → it opens as before; open an image and it shows on the canvas
- [x] Open `qa/TEMPLATE.md` on the dev branch → it has a `Tested on:` line and a `## Linux (optional)` section

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: EndeavourOS, ThinkPad X1 Carbon 6th gen (Intel UHD 620), X11 or Wayland not checked, dev-5440f43 (dragging in from the file manager failed there; it passed on dev-a794f2b after the fix in PR #24)

- [x] Download the `.AppImage`, run `chmod +x` on it, then run it → the MemeForge window opens
- [x] Open an image (Ctrl+O or drag it in from the file manager) → it shows on the canvas; zoom with the wheel and cut part out with the Scissors (S) → both work as on Windows
- [ ] Install the `.deb` with `sudo apt install ./MemeForge_*.deb` → MemeForge appears in the app menu and opens from there

Not tested: the `.deb` step needs `apt`, which EndeavourOS (Arch-based) doesn't have.
