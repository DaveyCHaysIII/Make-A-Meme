# 10. Project files store data, not pictures

Status: accepted (2026-12-25)

## Context
Make-A-Meme had no way to save a project: closing the window lost every layer, and Ctrl+S
saves only the flattened picture. The owner found this while making the app icon during the
1.0 free-form testing (#121) and wants project files in 1.0 (M8).

The app is still being developed, so the owner asked how a project saved now can still open
several milestones later. The owner proposed a data-oriented file, like a game's WAD file:
save each layer, its basic information and the settings attached to it, and have the app
recreate the project from them, rather than saving finished pictures. Most future changes
then add settings rather than change them.

## Decision
- **A `.meme` file is a zip:** `project.json` holds all the data, plus a PNG for each picture
  that can't be rebuilt from data.
- **Everything that can be data is data:**
  - the canvas size, the crop frame, and the layer order;
  - each layer's position, size, rotation, flip, opacity, blend mode and visibility;
  - its adjustments and filters;
  - its Scissors cut-out (the shape's points);
  - text as its words, font name, style and box (re-rendered on open).
  
  The app recreates the picture from these.
- **Pixels are stored only where nothing else can rebuild them:** imported and pasted
  images, Brush paint, and Eraser masks, each as a PNG. Brush strokes are not stored as
  strokes to replay. A replay would depend on the brush code, so a later brush change would
  redraw old work differently, and many strokes would make opening slow.
- **Effects take the current look.** Since adjustments and filters are stored as settings,
  an old project opened in a newer app shows any improved filter. Old versions of effects are
  not kept.
- **Additions don't need a new version.** A setting missing from an older file means "off",
  or its default. `project.json` has a `format` number, raised only for a change that isn't an
  addition (a setting renamed, split or given a new meaning). Each raise comes with an upgrade
  step from the version before, and opening an old file runs the steps in turn. The rest of
  the app only ever sees the current shape.
- **Newer files are handled carefully.**
  - A file from a newer format version opens only after a warning that some of it may not
    show.
  - Settings the app doesn't know are kept and written back when it saves, not dropped.
- **Old files stay tested.** A sample `.meme` of each format version, with a golden image of
  how it looks, is kept in `tests/`. CI opens each one on every PR, so no change can break
  old projects without failing.

## Consequences
- Every new layer setting must have a default that means "as before". That's checked in
  review.
- A missing font shows the text in the fallback font, as it does now, until the font is
  installed.
- A project's size is mostly its source images. A photo with text is about the photo's PNG
  size.
- Renaming or changing the meaning of a stored setting costs a format version, an upgrade
  step and a new sample file, so it's rare.
