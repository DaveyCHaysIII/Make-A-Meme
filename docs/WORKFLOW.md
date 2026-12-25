# Workflow: branches, PRs and QA gates

```
feat/<name> ──PR──▶ dev ──release PR──▶ main (production)
   must bring QA tasks     every QA task must be checked
```

## Branches

| Branch | Purpose | How changes arrive |
|---|---|---|
| `main` | Production. Every merge publishes a versioned release. | PR from `dev` only |
| `dev` | Integration. Every merge publishes an installable pre-release for QA. | PR from `feat/*` |
| `feat/<name>` | One feature or milestone. | Direct commits |

## QA tasks

QA tasks are Markdown checklists in the repo, so they are versioned, reviewed with the code,
and checked by CI.

```md
# QA: Scissors tool  (PR #12)

Tested on: Windows 11, laptop, Intel graphics

- [ ] Paste two images, press S, click 5 points, click the first point → the outside is hidden
- [ ] Drag a point after closing → the cut-out updates live

## Linux (optional)

Tested on:

- [ ] Every step above passes on the Linux build → same results as on Windows
```

Each step is something a person does on Windows with the installed dev build, followed by
`→` and what they should see. See `qa/TEMPLATE.md`.

**Required and optional checks.** The steps at the top are required: a release waits until
they are all ticked. Steps under a heading marked `(optional)`, such as `## Linux (optional)`,
never block anything. They record how far the Linux build has been checked.

**Tested on.** A `Tested on:` line records the machine a section was checked on: the OS and
version and, for Linux, the distro, X11 or Wayland, and the GPU. Leave it empty if a
section was not tested.

**What the release notes say.** Every release starts with a QA summary of each checklist it
ships, for Windows and Linux. The summary gives how many steps passed or were waived, and on
which machine. A section nobody ran reads "not tested". `npm run qa:check -- report --since
<last tag>` prints the same summary locally.

**Version 1.0 needs Linux QA too.** Decided by the owner on 2026-12-19: before the 1.0
release (after M7), every checklist in `qa/done/` and `qa/pending/` has its Linux section
ticked too, so 1.0 ships with both builds feature-tested. That includes the Linux sections
earlier releases left unticked. A step that can't be done on the owner's Linux machine (for
example the `.deb` steps on a non-Debian distro) is waived the usual way, with its reason.
Releases before 1.0 keep Linux QA optional.

**Linux-only checklists.** A checklist the owner can't do on Windows (decided on 2026-12-24 for
the touchpad, as there is no Windows touchpad to test on) puts all its steps under
`## Linux (optional)` and says why at the top. It has nothing to tick on Windows, so it never
blocks a release before 1.0, and it stays in `qa/pending/` until its Linux steps are ticked.
The `qa-complete` check enforces it: from version 1.0 in `package.json`, it fails while any
Linux task in `qa/done/` or `qa/pending/` is unticked, and it lists the checklists that have
no Linux section (those from before the Linux builds). Those are covered by
`qa/pending/linux-backfill-1-0.md`, which checks on Linux only what no later Linux checklist
already does: steps that later checks use all the time, such as opening files, aren't repeated.

**Free-form testing before 1.0** (exploratory testing, or "dogfooding": the owner using the app
for real work). Decided by the owner on 2026-12-25: using the app for real found things no
checklist did (#115, #119), and a missing feature (project files, #124). So before 1.0 the owner makes five different items
with the app, start to finish, and posts a short report on each to issue #121. Every
"felt off" in a report gets an outcome there: a fix, a decision, or "fine as it is".
`qa/pending/free-form-1-0.md` has a box per item, so `qa-complete` blocks the release until all
five are ticked. The agent never ticks them; the owner does when the reports are posted.

**A gap found in free-form testing can become a milestone before the release.** If the
testing finds something missing that's big enough to need its own milestone, the owner decides
whether it goes into this release or the next. If it goes in, it's planned like any milestone:
an issue, an ADR for lasting choices, one PR, a QA file, and a code tour if it's the second since
the last one. The free-form testing then covers it too. Project files (M8, #124) were the first.

**Automated checks always block.** Optional means only the manual QA. The Linux build is a
required CI check like the Windows one, and a release is published only when both
installers build.

### Gate 1: feature → dev (`qa-attached`)

The PR must add or change a file under `qa/pending/` that has a `# QA:` title and at least one
unchecked `- [ ]` task. PRs that change nothing a person could test (docs, CI) can use the
`no-qa` label to skip it.

### Gate 2: dev → main (`qa-complete`, `source-is-dev`, `version-is-new`, `readme-updated`)

- The PR must come from `dev`.
- No file under `qa/pending/` may have an unchecked required task (optional sections don't count).
- The version in `package.json` must not have a GitHub release yet, and must match
  `src-tauri/Cargo.toml`. The release PR's head is `dev` itself, so it picks up a bump merged
  into `dev` and re-runs this check.
- `README.md` must have changed since the last release and mention the new version
  (`readme-updated`), so the front page never describes an older version.

### Doing QA

1. Each merge to `dev` publishes a pre-release named `dev-<sha>` under GitHub Releases, with
   the Windows installer (`.exe`, `.msi`) and the Linux `.AppImage` and `.deb`. Install it.
2. Work through the files in `qa/pending/` on `dev`. Tick each box (`- [x]`) that passes and
   fill in the `Tested on:` line. The Linux section is optional: tick it if you checked the
   Linux build, and leave it unticked otherwise.
3. For a failure, leave the box unchecked and open an issue; the fix comes in as a new
   feature PR.
4. When a file is fully ticked, move it to `qa/done/`. Commit the ticks and moves in a small
   `qa/<date>` PR to `dev` with the `no-qa` label.
5. When `qa/pending/` has nothing unchecked, bump `version` in `package.json` and
   `src-tauri/Cargo.toml` (and their lockfiles) **and update `README.md`** in a small `no-qa`
   PR to `dev`. The README update covers: the status line, what the release adds to "What
   works now" and "How to use", and a new screenshot if the UI changed visibly. Keep it
   short until the MVP is feature complete. Then open the
   release PR from `dev` to `main`. **Merge the bump into `dev` first and the release PR last:**
   merging the release PR publishes whatever `dev` holds at that moment. The `version-is-new`
   check blocks the release PR until the bump is in, and `readme-updated` until the README
   change is.
6. **Right after the release PR merges, sync `main` back into `dev`.** Merging the release
   PR adds a merge commit to `main` that `dev` doesn't have. Until `dev` has it, the next
   release PR shows "This branch is out of date". GitHub's "Update branch" button can't fix
   that, because `dev` only accepts pull requests. The agent opens a `feat/release-sync-<version>`
   branch from `main` and a PR into `dev` with the `no-qa` label. It changes no files, only
   history; merge it once its checks pass.

**Agents never tick QA boxes.** The `qa-attached` check prints any boxes a PR ticks, so a
reviewer can confirm a person did it.

## Owner code review (every second milestone)

The owner reads the code, not only the running app, so that the person responsible for the
project understands it. Agents write most of it, and that's the reason to keep reading it.

- **When:** after every second milestone PR (an `M#` milestone from `docs/SPEC.md`; M3b
  counts as one) merges into `dev`, and before the next release PR. The first review covered
  M0–M3 with [`CODE-MAP.md`](CODE-MAP.md). The next is due after M3b and M4, then after M5
  and M6, then after M7 and M8 (M8 was added before 1.0, see #124).
- **What the agent adds**, in a small PR to `dev`:
  - `docs/tours/<milestones>.md`, a code tour. It lists the files and functions that changed,
    in reading order, with what each does, why it was built that way, and where the agent
    is least sure. It covers the files with major changes, not everything.
  - `qa/pending/code-review-<milestones>.md`, a checklist titled `# QA: Owner code review,
    <milestones>`, with one unticked box per area of the tour.
  - Updates to `CODE-MAP.md` if a folder's role changed.
- **What the owner does:** reads the tour alongside the code, asks questions on the PR or
  in the session, and ticks each box once that area is read. Questions are the point: code
  that is hard to explain is often a candidate for simplifying.
- **Enforcement:** the checklist sits in `qa/pending/`, so the `qa-complete` gate blocks the
  release until it's fully ticked. The release notes report it as "Owner code review: n/n
  areas read", with no Windows or Linux status. As with QA, agents never tick these boxes.

## Branch protection (GitHub settings)

`scripts/setup-branch-protection.sh` applies these with `gh` (needs admin rights on the repo):

- **main**: require a PR; required checks `source-is-dev`, `qa-complete`, `version-is-new`, `readme-updated`, `Lint, typecheck, unit tests`,
  `Playwright (golden images)`, `Rust (clippy)`, `Windows build`, `Linux build`; no force pushes or deletion.
- **dev**: require a PR; required checks `qa-attached`, `Lint, typecheck, unit tests`,
  `Playwright (golden images)`, `Rust (clippy)`, `Windows build`, `Linux build`; no force pushes or deletion.

## Agentic loop for a milestone

1. The milestone issue holds the acceptance criteria.
2. An agent branches `feat/<milestone>` from `dev`, implements, and adds tests and the QA file.
3. The agent runs all checks locally and drives the browser build with Playwright, attaching
   screenshots to the PR.
4. The agent opens the PR to `dev` and runs `/code-review`, then fixes the findings. The PR's
   "Code review" section lists the findings and what happened to each. **The owner doesn't
   merge a feature PR whose Code review section is empty.**
5. The owner reviews and merges. CI publishes the dev build for QA.
6. **The agent closes the milestone issue** (and any issue the PR fixes) right after the merge.
   `Closes #N` in a PR only works when it merges into the default branch (`main`), and
   feature PRs merge into `dev`, so GitHub won't do it.

## Decisions

A decision made in conversation (what to build or not, how a feature should work, a process
change) is written down before the work it affects starts: as an ADR in `docs/adr/` for
lasting technical or product choices, and in the milestone issue for details of one feature.
Chat sessions are temporary; the repository is the record.

Process changes also get an entry in the changelog in
[`BUILDING-WITH-AGENTS.md`](BUILDING-WITH-AGENTS.md): what went wrong or was missing, and
what changed.
