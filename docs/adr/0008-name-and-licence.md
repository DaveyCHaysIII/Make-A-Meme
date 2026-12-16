# 8. The app is called Make-A-Meme, and it is MIT-licensed

Status: accepted (2026-12-16). Replaces the placeholder name "MemeForge" (issue #54).

## Context
"MemeForge" was always a placeholder. The owner wanted a name that says what the app does
and is fun to say. Separately, the owner wants the app to be free for anyone, forever, and
doesn't mind it being copied, forked or reused in other projects, including commercial ones.

Before choosing, the owner searched the US trademark register (tmsearch.uspto.gov, live
marks, software class 009). "Make A Meme", "Make-A-Meme" and "makeameme" turned up no
registered or pending mark. That is a search, not a legal clearance: the meme-generator
website makeameme.org uses a similar name without a registration, so web searches for the
name will find it too.

## Decision
- **The app is named Make-A-Meme**, written with the hyphens and capitals. The rename itself
  (window title, installers, package names, app identifier, docs) is the work in #54.
- **The GitHub repository is renamed too**, to `make-a-meme`. GitHub redirects the old
  address, so existing links and clones keep working.
- **The code is under the MIT License**, copyright the owner. Anyone may use, copy, change,
  fork, sell or bundle it, as long as the licence notice stays with copies of the code.
  MIT was picked over a public-domain dedication (Unlicense, CC0) because it is the most
  widely understood permissive licence and the one Tauri and Preact themselves use, and over
  copyleft (GPL), which would require forks to stay open; the owner doesn't want to require
  anything. A public-domain dedication was considered and turned down: keeping the notice is
  fine.
- **Bundled things keep their own licences**, listed with the app's credits: Anton (SIL Open
  Font License, which asks that its licence ship with the font) and the README's snowflake
  photo (CC BY 4.0, `docs/screenshots/CREDITS.md`). Test-only fixtures such as Creepster are
  dev dependencies and don't ship.

## Consequences
- The rename PR adds `LICENSE` (MIT), the `license` field in `package.json` and
  `src-tauri/Cargo.toml`, and the Anton licence text where the app is installed or credited.
- Releases from then on are Make-A-Meme. v0.2.0 and v0.3.0 keep the old name (#54).
- If a conflict with the name ever comes up, it's renamed again; nothing technical depends on
  it beyond what #54 lists.
