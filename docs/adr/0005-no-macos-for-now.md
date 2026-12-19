# 5. No macOS build for now

Status: accepted (2026-12-13)

## Context
Make-A-Meme ships for Windows, with Linux builds whose QA is optional (see `docs/WORKFLOW.md`).
After M3b the owner asked whether to add a macOS release. Tauri can build one, but:

- The owner has no Mac, so nobody can do QA on one. A build nobody has checked would be
  released untested.
- macOS blocks unsigned, un-notarized apps by default. A usable build needs an Apple
  Developer account (paid yearly) and signing in CI.
- macOS CI runners count ten times toward GitHub Actions minutes.

## Decision
No macOS build until there is a person and a machine to QA it on. The code stays
cross-platform (Tauri, WebGL2, the `src/platform/` boundary), so adding one later is a CI and
signing task, not a rewrite.

## Consequences
- Releases list Windows and Linux only.
- Platform code must not assume Windows or Linux in ways that would block macOS later; keep
  OS-specific behaviour in `src/platform/` and `src-tauri/`.
- Revisit when a Mac tester is available.
