# QA: The Properties panel fits at every width  (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

Open an image and click its layer, so Properties shows. Click **Deep fry** once, so every slider has a value.

- [ ] Drag the right panel's left edge as far right as it goes (the narrowest panel) → each label sits above its slider, every slider has a visible track, **Deep fry** is on one line, **Reset** is fully visible (it may move to the line below), the Blend menu reads "Normal", and there is **no horizontal scrollbar** at the bottom of the panel
- [ ] Drag the edge back to about the middle (the default width, about 240 px) → labels sit to the left of their sliders, nothing is cut off, no horizontal scrollbar
- [ ] Drag it as far left as it goes (the widest panel) → the sliders get longer, and the numbers stay at the right edge
- [ ] At the narrowest width, open the Blend menu and pick **Overlay** → the menu reads "Overlay" in full
- [ ] At the narrowest width, drag Hue to -180 and Saturation to 200 → "-180°" and "200%" are shown in full, and the sliders don't jump around as the numbers change
- [ ] Close and reopen the app → the panel keeps the width you left it at, and still fits

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
