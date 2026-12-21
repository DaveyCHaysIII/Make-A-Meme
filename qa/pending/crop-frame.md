# QA: Crop frame  (PR #<number>)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases.

Tested on: <Windows version, machine, GPU>

- [ ] Open or paste an image, then press **C** (or click **Crop** in the tool bar) → handles appear on the canvas edges, the hint says "Drag the edges to crop", and the Layers panel has a **Crop frame** row pinned above the layers. The tool bar shows **Size** (the canvas's width × height), an eye and a Reset button
- [ ] Drag the right-hand handle halfway in → everything right of the frame is darkened. The status bar says e.g. "960 × 1080 (cropped)" and the Crop frame row shows the same size
- [ ] Press **Ctrl+C** and paste into Paint or Discord → only what was inside the frame is pasted. The status bar said "Copied the meme (… , cropped)"
- [ ] Press **Ctrl+S** and save a PNG → the file is the cropped size. The message says the size and "cropped"
- [ ] Drag inside the frame → the frame moves (the cursor is a move cursor). Hold **Shift** while dragging → it moves along one axis only. Hold **Shift** on a corner handle → the frame keeps its shape
- [ ] Press **Escape** in the middle of a drag → the frame goes back to where it was
- [ ] Drag a corner handle outward past the canvas → the frame grows; inside it, past the canvas, is the transparent checkerboard. Copy or save → the extra space is transparent (white over a white background in Paint)
- [ ] Move a layer so it hangs off the canvas (Move tool, V) → the part off the canvas is still drawn, darkened. Switch to Crop and drag the frame out over it → copy and save now include that part
- [ ] Switch to another tool (V, B, T) → the outside stays darkened, but lighter than in the Crop tool. Your layers, text and paint are exactly where they were: cropping moved nothing
- [ ] Click the eye on the **Crop frame** row (or in the tool bar) → the frame turns off: nothing is darkened inside the canvas, the row looks faded, and Copy takes the whole canvas again. In the Crop tool the frame shows as a dashed outline in the same place. Click the eye again → the same crop is back
- [ ] Click a size number in the tool bar, type 500, press Enter → the frame is that wide; its top-left corner stays put
- [ ] Click **Reset** → the frame goes back to exactly the canvas. If the frame was off, it stays off
- [ ] **Ctrl+Z** after each of the above → each drag, typed size, eye click and Reset undoes one step at a time; Ctrl+Y redoes them
- [ ] With the frame on, press **Ctrl+0** → the view fits the frame, not the whole canvas
- [ ] Click the **Crop frame** row while another tool is selected → the Crop tool is selected
- [ ] Press **Ctrl+N** and create a new canvas, or delete every layer → the frame is gone (Copy takes the whole new canvas). Ctrl+Z → the old picture comes back with its frame

## Linux (optional)

Doesn't block a release. Leave it unticked if you didn't check Linux; the release notes will
say "not tested".

Tested on: <distro and version, X11 or Wayland, GPU>

- [ ] Every step above passes on the Linux build (`.AppImage` or `.deb`) → same results as on Windows
