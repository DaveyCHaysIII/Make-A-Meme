# QA: Tool bar fits on one line at any window width  (issue #12)

Build: install the latest `dev-<sha>` pre-release from GitHub Releases. Have any photo ready and open it.

Tested on: Windows 10 Home, dev-de065ae

- [x] Launch MemeForge at its default size (or maximize it) and press **S** → the tool bar shows the tool names next to their icons, and "Crop to cut-out" and "Remove cut-out" each sit on one line
- [x] Make the window just under its default width (below 1260 px; for example, half of a 2560 px screen), with Scissors still active → the tool buttons become icons only, and every Scissors option ("Feather", "Invert", "Crop to cut-out", "Remove cut-out") is fully visible on one line, nothing cut off at the top or right
- [x] Click the **Feather** slider, then press **Tab** until a Scissors option (e.g. "Crop to cut-out") has keyboard focus (Tab alone, with nothing focused, hides the side panels) → its focus ring is fully visible, not cut off at the top or bottom
- [x] Hover over each icon-only tool button → its tooltip still says the tool's name and key (e.g. "Scissors (S)")
- [x] Shrink the window to its smallest width → the "MemeForge" name at the left disappears, the Feather slider gets shorter, and every option is still fully visible
- [x] At the smallest width, press **V** and click the photo → the Move options (the layer name, flip and reset buttons) fit on one line too
- [x] Widen the window back to full size → the tool names and the "MemeForge" name come back
