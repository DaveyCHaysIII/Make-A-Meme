# QA: Owner code review, M7 and M8

Read [`docs/tours/m7-m8.md`](../../docs/tours/m7-m8.md) alongside the code. Tick an area
once you have read it and your questions on it are answered.

- [ ] 1. The crop frame in the model: ADR 9, `CropFrame`, `outputRect`, `dragCropHandle`, `setCropCommand`
- [ ] 2. The crop frame on screen: `viewRegion`, `regionStep`, `screenRegion`'s hold, the dim, the Crop tool and its overlay
- [ ] 3. A new blank canvas: `blankPixels`, `createCanvas`, `newCanvasCommand`, the dialog
- [ ] 4. The speed pass: `layerPassRect` and boxed passes, no allocations during drags, frame timing, `npm run bench`
- [ ] 5. No image leaks: `imageHolders`, history `reachableImages`, one preview per text edit, the leak check
- [ ] 6. Input and small fixes: `wheelSource` and pinch, the shortcut sheet, `textImageFits`, the canvas that never scrolls
- [ ] 7. Ctrl+C copies a layer: `layer-clipboard.ts` signatures, `copy` / `pasteCopiedLayer`
- [ ] 8. The format: ADR 10, `project.ts` (defaults, unknown keys kept, `FORMAT` and upgrades, newer warns)
- [ ] 9. The file and its pictures: `project-file.ts`, `project-io.ts`, straight alpha, masks as grey PNGs, text drawn again
- [ ] 10. Saving, opening and unsaved changes: `saveProject`, `confirmDiscard`, `loadProject`, `unsavedChanges`, the prompt, the v1 sample
- [ ] 11. The platform side and Rust: `platform/project.ts`, `project.rs`, file association, the close request
