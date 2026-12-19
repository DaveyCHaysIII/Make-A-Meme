# 1. Tauri 2 + TypeScript + WebGL2

Status: accepted

## Context
Make-A-Meme is a Windows desktop app that must start fast and stay smooth on 4K canvases. It is
built mostly by AI agents working in Linux containers, and they need to see what they built.

## Decision
Use Tauri 2 for the window and OS access, TypeScript for the app, and WebGL2 for all pixel work.

## Consequences
- The UI runs in a browser, so agents can run it in headless Chromium, drive it with Playwright
  and compare screenshots. This is the main reason for the choice.
- The installer is small (WebView2 ships with Windows 10/11) and starts in well under a second.
- Compositing, masks, blend modes and color adjustments run on the GPU.
- Rejected: Electron (large and slow to start), C#/WinUI (cannot be built or run on Linux, so
  agents would work blind), Rust + egui (harder UI work and UI testing).
