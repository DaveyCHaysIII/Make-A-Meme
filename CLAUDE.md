# CLAUDE.md

Make-A-Meme is a quick, snappy Windows image editor for making memes: import or paste images,
cut them out, adjust colors, add meme text, composite, export or copy. It is **not** a full
image editor. The full spec is `docs/SPEC.md`; read it before starting a milestone.

Stack: **Tauri 2** (Rust, kept thin) + **TypeScript** + **WebGL2**, built with Vite.

## Commands

```bash
npm ci                 # install
npm run dev            # browser dev server on :1420 (no Tauri needed)
npm run tauri dev      # the real desktop window
npm run lint           # eslint
npm run typecheck      # tsc --noEmit
npm test               # vitest unit tests (tests/unit)
npm run e2e -- --trace off   # Playwright against the browser build (tests/e2e)
npm run qa:check -- complete # run QA gate 2 locally
npm run bench          # speed benchmark: main-thread time per interaction on a 4K canvas
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```

Before opening a PR, all of these must pass: lint, typecheck, test, e2e, clippy.

## Architecture rules (see docs/ARCHITECTURE.md)

- `src/model/` is **pure data**: no DOM, no WebGL, no Tauri. ESLint enforces this.
- `src/commands/` holds every document change as a command with do/undo. Nothing mutates
  the document except a command.
- `src/render/` draws the model. The viewport and export share **one** render path.
- `src/tools/` are small state machines: pointer events in, commands out. Tools never draw
  pixels into the document directly.
- `src/ui/` is Preact (see docs/adr/0004). It reads Editor state and calls Editor methods; it never touches pixels.
- `src/platform/` is the only place that may import `@tauri-apps/*`. It has a browser
  implementation so Playwright can test everything without Tauri.
- Rust (`src-tauri/`) only does OS work: dialogs, files, clipboard. No image processing.

## Testing rules

- Pixel math gets a CPU reference implementation in TS with unit tests; GPU output is
  compared against it.
- Every visible feature gets a Playwright test. For rendering, use golden images
  (`toHaveScreenshot`) of fixture documents, not of the whole UI.
- Add `data-testid` attributes for anything a test needs to find.

## Branches, PRs and QA (see docs/WORKFLOW.md)

- `main` is production, `dev` is integration. **Work only on `feat/<name>` branches.**
- Open PRs **to `dev` only. Never to `main`.** Release PRs (dev → main) are opened only
  when the owner asks.
- **After a release PR merges, sync `main` back into `dev`** with a `no-qa` PR from a branch cut
  from `main` (see docs/WORKFLOW.md, "Doing QA" step 6). Otherwise the next release PR is out of date.
- **Every feature PR must add `qa/pending/<feature>.md`** with manual test steps for a person
  on Windows, each with its expected result (copy `qa/TEMPLATE.md`). CI blocks the PR
  otherwise. Keep its `## Linux (optional)` section: Linux QA never blocks a release, but
  the Linux build and all automated checks do. Docs- or CI-only PRs use the `no-qa` label instead.
- **Never tick a QA box (`- [x]`), and never move a QA file to `qa/done/` unless the owner
  says they have ticked it.** QA is a person checking a real build; automated tests are not QA.
- Run `/code-review` on your PR and fix what it finds before asking for merge. Fill in the
  PR's "Code review" section with each finding and its outcome; the owner won't merge
  without it.
- **Once you've told the owner a PR is ready, don't push to it again without saying so in the
  same message** ("PR #N changed, don't merge yet").
- **After a PR merges into `dev`, close its milestone issue** (and issues it fixes):
  `Closes #N` only works on `main`.
- **Every release PR (dev → main) updates `README.md`**: status, what's new, and a screenshot
  if the UI changed. The `readme-updated` check enforces it (README changed since the last release and
  names the new version).
- **Images in the README, docs and PRs are real screenshots of the app** (the release they
  describe, or the PR's own build), even if that means an empty canvas. Never generated,
  drawn or edited pictures, and never a screenshot showing features the release doesn't
  have. Test fixtures (gradients, rings) are test data and stay in tests. Never create, draw
  or fetch AI-generated images for the project, and add no feature that generates imagery
  without the owner's decision (docs/adr/0007).
- **Decisions made in chat get written down** before the work they affect: an ADR in
  `docs/adr/` for lasting choices, the milestone issue for feature details. Process changes
  also get an entry in `docs/BUILDING-WITH-AGENTS.md`.
- One milestone per PR. Link the milestone issue in the PR description.
- **Plan, build and review are separate conversations** (docs/WORKFLOW.md, "Plan, build, review").
  They hand over through `docs/plans/<issue>-<name>.md` (copy `docs/plans/TEMPLATE.md`), never
  through chat. Milestones, rendering, file format and Rust changes, bugs of unknown cause and
  second attempts at a fix need a plan.
  - **Planning:** write no feature code. Mark each thing the plan relies on verified or assumed.
  - **Building:** write the read-back and check the assumptions before any code. If the plan
    turns out wrong in a big way, stop and tell the owner; don't work around it.
  - **Reviewing:** read the plan and its build log first, and question the plan as well as the code.
- **After every second milestone merges, write a code tour for the owner** (`docs/tours/` plus
  a `qa/pending/code-review-*.md` checklist) before the next release. See docs/WORKFLOW.md,
  "Owner code review".

## Style

- TypeScript strict mode, no `any` without a comment explaining why.
- Small modules, named exports, no default exports.
- Keep the UI snappy: no work on the main thread that can't finish in a frame (16 ms) on a
  4K canvas; move heavy pixel work to the GPU or a worker.
