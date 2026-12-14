# QA: Owner code review, M3b and M4

Read [`docs/tours/m3b-m4.md`](../../docs/tours/m3b-m4.md) alongside the code. Tick an area
once you have read it and your questions on it are answered.

Done 2026-12-14. The owner read the tour with the agent's commentary and asked for all
areas to be marked covered. In their words, some of it is above them, but the commentary
helped get them up to speed. Read as an overview, not line-by-line review.

- [x] 1. Pixels that change: `PaintImage` (tiles, stale flags, revision)
- [x] 2. The GPU brush: `StrokePath`, the dab reference, `BrushRenderer`
- [x] 3. `Painter`: copy-on-write, preparations and the stroke's undo step
- [x] 4. Undo memory: `History` cost and budget, `pixelPatchCommand`
- [x] 5. The Eraser's mask edit in the compositor, and hit testing through it
- [x] 6. Removing a file removes its layers (#30): `removeFileCommand`, `releasesOnDrop`
- [x] 7. Tools and UI glue for the brush: `BrushTool`, tool bar options, outline, shortcuts
- [x] 8. Adjustments and filters: the model, `adjustPixel` / `ADJUST_GLSL`, `setFilters`
- [x] 9. JPEG-ify: `JpegFilter`, the worker, `readImage`
- [x] 10. The Properties panel sliders and buttons
