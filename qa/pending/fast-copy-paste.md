# QA: Fast copy and paste (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

Fixes #129. Keep Task Manager open beside the app for these.

- [ ] Open a 4K photo and add a large text layer (several lines, big font). Select the text layer and press **Ctrl+C** → "Copied the layer" within a moment, with no freeze
- [ ] Press **Ctrl+V** → the copy appears straight away, with no noticeable CPU spike in Task Manager
- [ ] Press **Ctrl+V** several more times quickly → each copy appears at once, a little further down and right; the app never stops responding
- [ ] Select the photo layer itself and press **Ctrl+C**, then **Ctrl+V** → it copies and pastes within a second or so, and memory in Task Manager settles back down afterwards
- [ ] Copy a screenshot in another app (Win+Shift+S), then press **Ctrl+V** in Make-A-Meme → the screenshot is pasted as an image, not the earlier layer
- [ ] With a layer copied, press **Ctrl+Shift+C**, then paste into Paint or a chat app → the whole meme is pasted there
- [ ] Drop a large photo onto the window, and open one with **Ctrl+O** → each opens quicker than before
- [ ] Save a project with a 4K photo (**Ctrl+Shift+S**) and open it again → each takes a second or two at most
- [ ] With a "Save the project first?" question showing, click somewhere outside its buttons, then press **Escape** → the question closes as Cancel

## Linux (optional)

Doesn't block a release before 1.0, but 1.0 needs its Linux steps ticked (`docs/WORKFLOW.md`).

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → the same results, except that pasting a copied layer still reads the picture back first (Linux has no clipboard sequence number), so expect a short pause for big layers
