# 6. Fonts come from the operating system

Status: accepted (2026-12-13), for M5 (Text)

## Context
Meme text needs fonts. Image editors that scan and load every font at startup (GIMP's
"loading fonts" pause) are slow to open. Users also want fonts that ship with no operating
system, such as XBAND Rough.

## Decision
- **Installing fonts is the user's job, done in the OS**: on Windows, right-click → Install
  (per user, no admin needed); on Linux, `~/.local/share/fonts/` or the desktop's font
  manager. Make-A-Meme has no font loader or font folder of its own.
- **The font list comes from the OS, in Rust, on a background thread**, started shortly after
  launch and never blocking it. It must include per-user fonts on Windows.
- **The list refreshes when the font picker opens**, with a refresh button too, so a font
  installed while the app is open shows up.
- **Fonts load on first use.** System fonts are drawn by the webview by name; before text is
  drawn into a layer the app waits for the font to be ready, showing "Loading font…" only if
  that takes more than about 150 ms.
- **The picker shows each name in its own font, for visible rows only.**
- **A meme font is bundled:** Anton (SIL Open Font License), a free near-twin of Impact, as
  the default. Impact itself can't be shipped and isn't on Linux.
- **A missing font is reported**, never silently replaced: the Properties panel says which
  font is missing and which is shown instead.
- **QA uses Creepster** (Google Fonts, SIL Open Font License): free, legal, unlikely to be
  installed, and unmistakable when it works. Automated tests load it from a fixture file.

## Consequences
- Startup time doesn't grow with the number of installed fonts.
- A system font is drawn into the exported image, so exports look right anywhere. Only a
  future editable project format would need to handle a font missing on another machine.
- QA covers installing a font with the app open, on Windows and on Linux (EndeavourOS).
