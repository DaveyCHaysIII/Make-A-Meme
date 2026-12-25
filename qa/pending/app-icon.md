# QA: The app icon  (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

- [ ] Open the downloaded installer's folder in File Explorer → the installer shows the new yellow "MAM" icon, not the old "M"
- [ ] Run the installer → the installer window and its taskbar button show the new icon
- [ ] Open Make-A-Meme from the Start menu → the Start menu entry, the window's title bar (top left) and its taskbar button all show the new icon
- [ ] Pin it to the taskbar, then close and reopen it → the pinned icon is the new one (if it still shows the old one, restart Explorer or sign out and in; Windows caches icons)
- [ ] Press **Alt+Tab** with the app open → the new icon, sharp rather than blurry
- [ ] Open **Settings → Apps → Installed apps** and find Make-A-Meme → the new icon
- [ ] On a desktop shortcut, if the installer made one, switch the desktop to large icons (right-click → View → Large icons) → the new icon, sharp

## Linux (optional)

Doesn't block a release before 1.0, but 1.0 needs its Linux steps ticked (`docs/WORKFLOW.md`).

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Run the `.AppImage` → its window and dock or taskbar entry show the new icon
- [ ] Install the `.deb` (or skip with a reason on a non-Debian distro) → the app menu entry and the window show the new icon
