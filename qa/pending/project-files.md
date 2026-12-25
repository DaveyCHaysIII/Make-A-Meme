# QA: Project files (.meme)  (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases. Install it with the
installer (not only the portable exe), so `.meme` files are registered.

Tested on: <Windows version, machine, GPU>

Set up first: open two images (one of them only into the Files panel, not placed), cut one
out with the Scissors, change its adjustments and add a filter, paint on it with the Brush,
erase part of it with the Eraser, add a text layer in a font other than Anton, and turn the
crop frame on.

- [ ] Look at the title bar → it reads `• Untitled - Make-A-Meme …`
- [ ] Press **Ctrl+Shift+S** → the system Save dialog asks for a name, with "Make-A-Meme project" as the file type
- [ ] Save it as `test` → the status bar says "Saved the project test.meme", the title bar reads `test - Make-A-Meme …` with no `•`, and Explorer shows `test.meme`
- [ ] Move a layer → the `•` comes back; press **Ctrl+Z** → it goes again
- [ ] Make a change and press **Ctrl+Shift+S** again → it saves straight away, with no dialog, and the `•` goes
- [ ] Press **Ctrl+S** → the usual PNG/JPEG Save dialog, as before (the project isn't touched)
- [ ] Close the window with no unsaved changes → it closes without asking
- [ ] Open Make-A-Meme again and press **Ctrl+O** → the dialog lists images and `.meme` files; pick `test.meme` → everything is back as it was: the layers in order, the cut-out, adjustments, filter, paint, erased part, the text (still editable as text, in its font), the crop frame, and the unplaced image in the Files panel
- [ ] Press **Ctrl+Z** → nothing to undo (the undo history isn't saved)
- [ ] Close Make-A-Meme and **double-click `test.meme`** in Explorer → Make-A-Meme opens with the project, and its icon shows on the file in Explorer
- [ ] Make a change, then close the window with the **X** → "Save the project first?" with **Save**, **Don't save** and **Cancel**; Cancel → the window stays, nothing lost
- [ ] Close again and pick **Save** → it saves over `test.meme`, then the window closes
- [ ] Open it, make a change, close and pick **Don't save** → the window closes; opening `test.meme` again shows it without that change
- [ ] With unsaved changes, press **Ctrl+N** and **Create** → the same question; **Cancel** keeps everything; **Don't save** makes the new canvas (Ctrl+Z still brings the old one back), and the title reads `• Untitled`
- [ ] With unsaved changes, open another project (Ctrl+O, or drag a `.meme` from Explorer onto the window) → the same question first; after **Don't save** that project opens
- [ ] Drag `test.meme` from Explorer onto the window → it opens (saving it afterwards asks where, because a dropped file's place isn't known on Windows)
- [ ] Click **Save project…** in the status bar → the same as Ctrl+Shift+S
- [ ] Rename a copy of any `.png` to `broken.meme` and open it → "Couldn't open broken.meme: …", and the current project stays as it was
- [ ] Save a project that uses a font, uninstall the font (or open the project on a PC without it), and open it → the text shows in the fallback font, as when a font is missing while editing
- [ ] Open a project with a 4K photo and save it → neither takes more than a second or two, and the window doesn't freeze

## Linux (optional)

Doesn't block a release before 1.0, but 1.0 needs its Linux steps ticked (`docs/WORKFLOW.md`).

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows, except: double-clicking a `.meme` works only with the `.deb` installed, and a dropped `.meme` saves back over itself without asking
