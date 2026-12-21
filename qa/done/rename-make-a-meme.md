# QA: the app is renamed Make-A-Meme  (PR #63)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: Windows, dev-41f3568

The app's name, installer and app identifier change, so Windows sees it as a new app. The
icon doesn't change yet: the new one comes from the owner later.

- [x] On the release page, look at the installer names → `Make-A-Meme_<version>_x64-setup.exe` and `Make-A-Meme_<version>_x64_en-US.msi`; nothing is called MemeForge
- [x] Install the new build without uninstalling MemeForge first → it installs as a separate app: the Start menu has both **Make-A-Meme** and **MemeForge**
- [x] Open Make-A-Meme → the window title says `Make-A-Meme <version> (dev-<sha>)`, and the tool bar's top-left says **Make-A-Meme** in the meme font (Anton)
- [x] Hover over its taskbar button → it says Make-A-Meme
- [x] Resize the Files or Layers panel, close the app and open it again → the panel keeps its new width (the width you'd set in MemeForge isn't carried over; that's expected)
- [x] Drag an image file onto the window → it opens, as before (the drop event was renamed)
- [x] Open a photo, add text in Anton and pick another font → text still works as in M5
- [x] Uninstall MemeForge (Settings → Apps → Installed apps → MemeForge → Uninstall) → it goes away; Make-A-Meme still opens and works
- [x] Settings → Apps → Installed apps → find Make-A-Meme → it's listed under that name, and uninstalling it from there works (reinstall it afterwards to keep testing)
- [x] On GitHub, switch the branch menu from `main` to **`dev`** (the licence reaches `main` with the next release), then open the **LICENSE** file → the MIT License. The README on `dev` ends with a Licence section naming MIT, and Anton's licence file opens from its link

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: EndeavourOS, ThinkPad X1 Carbon 6th gen (Intel UHD 620), Wayland, dev build of 2026-12-21

- [x] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows, with `Make-A-Meme_<version>_amd64.AppImage` and `.deb`, and the app listed as Make-A-Meme in your desktop's app menu (for the .deb)
