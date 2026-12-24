# QA: Touchpad scroll pans, pinch zooms  (PR #100)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

**Linux only.** Decided by the owner on 2026-12-24: there is no Windows touchpad to test on, so
these steps are checked on the Linux laptop only and there is nothing to tick on Windows. The
Windows build has the same touchpad code (`src/app/canvas-input.ts`).

## Linux (optional)

Doesn't block a release before 1.0; from 1.0 on, every Linux section must be ticked
(docs/WORKFLOW.md). Leave it unticked if you didn't check Linux; the release notes will say
"not tested".

Tested on: <distro and version, X11 or Wayland, GPU, touchpad and mouse used>

This needs a laptop touchpad, and a mouse with a notched wheel if you have one. Open a large image and zoom in a little (Ctrl+1) so there's room to pan.

- [ ] **Touchpad:** scroll with two fingers up, down, left and right over the canvas → the view pans in that direction and doesn't zoom
- [ ] **Touchpad:** flick two fingers quickly, then let go → the view keeps gliding and slows down as a pan; it never switches to zooming in the middle
- [ ] **Touchpad:** pinch two fingers apart, then together, over a detail of the image → the view zooms in and out around the fingers, and the detail stays under them. The app's window itself doesn't zoom (the tool bar and panels stay the same size)
- [ ] **Mouse:** turn the wheel a few notches → the view zooms toward the cursor, about 10% a notch, as before
- [ ] **Mouse:** hold Ctrl and turn the wheel → it zooms too. Hold Shift and turn the wheel → the view pans sideways
- [ ] With each tool (Move, Scissors, Brush, Text) picked, two-finger scroll and pinch → they pan and zoom the same way, and nothing is drawn or moved
- [ ] Press ? (if the shortcut sheet PR has merged) or F1 → the sheet lists "Touchpad: two-finger scroll · Pan" and "Touchpad: pinch · Zoom toward the fingers"
- [ ] Note here anything that still feels awkward with the touchpad (the issue asks which actions felt wrong)
- [ ] On Linux the mouse wheel is the step most likely to differ: if a notch pans instead of zooming, note it here
