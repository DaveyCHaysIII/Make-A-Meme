# QA: Free-form testing before 1.0  (issue #121, PR #122)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

Make five different things with the app, start to finish, the way you'd really use it, without looking anything up first. After each one, post a short report as a comment on issue #121 (the outline is in the issue). Tick a box once its report is posted. The suggested mix is in the issue, and the icon counts as one.

- [ ] Item 1 made and its report posted on #121 → the report says what you made, the build, what felt good and what felt off
- [ ] Item 2 made and its report posted on #121 → as above
- [ ] Item 3 made and its report posted on #121 → as above
- [ ] Item 4 made and its report posted on #121 → as above
- [ ] Item 5 made and its report posted on #121 → as above
- [ ] At least one item is saved as a project (Ctrl+Shift+S), the app closed, and the project opened again and finished (needs M8, #124) → it reopens as you left it, and the report says how that went
- [ ] Every "felt off" in the five reports has an outcome listed under it on #121 (fixed in a merged PR, a decision, or fine as it is) → nothing in the reports is left without an answer

## Linux (optional)

Doesn't block a release before 1.0, but 1.0 needs its Linux steps ticked (`docs/WORKFLOW.md`).

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Make one more item (any kind) on the Linux build (`.AppImage` or `.deb`) and post its report on #121 → same as the items above
