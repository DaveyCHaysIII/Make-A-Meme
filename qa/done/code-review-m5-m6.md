# QA: Owner code review, M5 and M6

Read [`docs/tours/m5-m6.md`](../../docs/tours/m5-m6.md) alongside the code. Tick an area
once you have read it and your questions on it are answered.

- [x] 1. The text layer in the model: `TextLayer`, `layoutText`, anchors, caption preset
- [x] 2. Drawing text into pixels: `renderText`, outline under fill, font metrics cache
- [x] 3. Editing: `TextEditing` sessions, previews, one undo step, preview image lifetimes
- [x] 4. The on-canvas text box: `TextBox` over the layer, Text tool clicks, typing vs shortcuts
- [x] 5. The Move tool on text: box width from the side handles, font size from the corners
- [x] 6. Fonts: ADR 6, `list_fonts` / `read_font` in Rust, `Fonts.load` and missing-font detection, the picker
- [x] 7. The clipboard: `arboard` in `clipboard.rs`, raw pixels over IPC, `platform/clipboard.ts`
- [x] 8. Ctrl+V: `Editor.paste`, `PastedPixels`, the text-paste rule, the Ctrl shortcuts
- [x] 9. The finished meme: `exportPixels`, the two PNG encoders, JPEG over white, the worker
- [x] 10. Saving: `pick_save_path` / `write_saved_file`, extension decides the format
