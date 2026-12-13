# QA: Owner code review, M3b and M4

Read [`docs/tours/m3b-m4.md`](../../docs/tours/m3b-m4.md) alongside the code. Tick an area
once you have read it and your questions on it are answered.

- [ ] 1. Pixels that change: `PaintImage` (tiles, stale flags, revision)
- [ ] 2. The GPU brush: `StrokePath`, the dab reference, `BrushRenderer`
- [ ] 3. `Painter`: copy-on-write, preparations and the stroke's undo step
- [ ] 4. Undo memory: `History` cost and budget, `pixelPatchCommand`
- [ ] 5. The Eraser's mask edit in the compositor, and hit testing through it
- [ ] 6. Removing a file removes its layers (#30): `removeFileCommand`, `releasesOnDrop`
- [ ] 7. Tools and UI glue for the brush: `BrushTool`, tool bar options, outline, shortcuts
- [ ] 8. Adjustments and filters: the model, `adjustPixel` / `ADJUST_GLSL`, `setFilters`
- [ ] 9. JPEG-ify: `JpegFilter`, the worker, `readImage`
- [ ] 10. The Properties panel sliders and buttons
