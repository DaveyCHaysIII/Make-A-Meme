# QA: Version in the window title and status bar

Build: install the latest `dev-<sha>` pre-release from GitHub Releases. Note its name on the Releases page (e.g. `dev-7e18f54`).

Tested on: Windows 10 Home, dev-de065ae

- [x] Launch MemeForge → the window's title bar reads "MemeForge 0.2.0 (dev-…)", where the part in brackets matches the name of the build you installed
- [x] Look at the right end of the status bar at the bottom → it shows "v0.2.0 · dev-…", with the same build name
- [x] Hover over that status bar text → the tooltip shows the full "MemeForge 0.2.0 (dev-…)"
- [x] Open an image so the status bar fills with its size, zoom and layer count → the version stays at the right end, clear of the other information
- [x] Hover over the MemeForge icon on the taskbar → its name shows the same version and build
