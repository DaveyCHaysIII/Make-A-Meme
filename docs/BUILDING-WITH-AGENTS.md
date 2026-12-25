# Building Make-A-Meme with AI agents

Make-A-Meme is written mostly by AI coding agents (Claude Code). The owner decides what gets
built, checks every feature by hand on real machines, reads the code, and merges. This page
is how that works, and how the process has changed as we found its gaps.

## Who does what

| | Agent | Owner |
|---|---|---|
| Plan | Drafts milestone issues from `docs/SPEC.md`; investigates and writes the plan (`docs/plans/`) | Sets priorities, makes product calls, approves the plan |
| Build | Writes code, tests, docs and the QA checklist on a `feat/*` branch | — |
| Check | Lint, types, unit and browser tests, `/code-review` in a separate conversation, and its fixes | Hand QA on Windows (and Linux, optional) |
| Ship | Opens PRs to `dev`, release PRs when asked | Merges, reads a code tour every second milestone |

The rules the agents follow are in [`CLAUDE.md`](../CLAUDE.md); the full process is in
[`WORKFLOW.md`](WORKFLOW.md). Lasting decisions are in [`adr/`](adr/).

## The guardrails

- **CI gates, not promises.** A feature PR can't enter `dev` without a QA checklist; a release
  can't reach `main` while a required QA box is unticked, if its version was already
  released, or if the README wasn't updated. Agents may not tick QA boxes.
- **GPU work is checked against plain code.** Every shader has a slow CPU version in
  TypeScript; browser tests compare the two pixel by pixel, plus golden images.
- **Review in layers.** `/code-review` on each PR, hand QA on each build, and an owner code
  tour ([`tours/`](tours/)) every second milestone.

## What the process caught

Agents write plausible code that is sometimes wrong. These were caught before a release:

- **Linux drag-and-drop replaced the app with the bare image** (QA on EndeavourOS, fixed in
  #24). The browser tests ran Chromium; Linux uses WebKitGTK, which reports file drops
  differently.
- **Removing a file left its layers on the canvas** (QA, issue #30, fixed in #34).
- **Brush strokes were invisible on a layer with "needs more JPEG"** (found while writing
  the M4 code tour, confirmed by `/code-review`, fixed in #38 with a test that fails
  without the fix).
- **M3b's first draft kept undo history with no memory limit** and read whole 4K images back
  from the GPU on the first stroke (`/code-review`, fixed before merge in #34).

## Process changelog

Each entry: what went wrong or was missing, and what changed. Newest last.

### 2026-12-10: QA as files, gated by CI
Starting point ([ADR 3](adr/0003-qa-gates-in-repo.md)). Each feature brings a Markdown QA
checklist; CI refuses feature PRs without one and releases with unticked boxes.

### 2026-12-11: Waiving a QA step explicitly
Two steps couldn't be run (no trackpad, no tiny test image). Rather than tick them or leave
them blocking, the owner waives them in the file with a reason (#11).

### 2026-12-12: Releases can't reuse a version
0.2.0 was published as **v0.1.0**: the release PR merged seconds before the version bump
reached `dev`, and both were green. Added the `version-is-new` check, and the rule "merge
the bump first, the release last" (#16).

### 2026-12-12: Dev builds are pruned
Every merge to `dev` publishes a test build, and they piled up (11). CI now keeps the newest
3 (#18).

### 2026-12-12: Linux builds, with optional QA
Added Linux installers. Automated checks block a release on Linux too, but hand QA on Linux
is optional and the release notes say whether it was done (#20).

### 2026-12-12: The owner reads the code
Hand QA shows the app works, not that the owner understands it. Added a guided code map
(#21) and a mandatory owner code tour every second milestone, enforced through a QA
checklist that blocks the release (#23).

### 2026-12-13: Sync `main` back into `dev` after each release
After 0.2.0, `dev` lacked `main`'s merge commit, so the next release PR would show as out of
date. Syncing is now a release step. Also fixed a race where the `no-qa` label, added just
after a PR opened, was missed by CI (#32).

### 2026-12-13: Code review must be on the PR; README updated every release
M4 merged without `/code-review`. The late review found three real bugs (#38). Changes
(#39):
- the PR template has a **Code review** section, and the owner doesn't merge a feature PR
  with it empty;
- every release PR must update `README.md` (`readme-updated` check);
- the agent closes milestone issues after merging into `dev` (`Closes #N` only works on
  `main`, so #30, #33 and #35 had stayed open);
- decisions made in chat are written down as ADRs before the work they affect
  ([ADR 5](adr/0005-no-macos-for-now.md), [ADR 6](adr/0006-fonts-come-from-the-os.md));
- this changelog.

### 2026-12-13: Real screenshots only
The first README screenshot was of the development build, with a sunset the agent drew in
code because it couldn't download a photo. It showed features the 0.2.0 release doesn't have,
in a picture that wasn't real. The owner rejected it. Images in the README, docs and PRs are
now real screenshots of the build they describe, even of an empty window (a `CLAUDE.md`
rule), and [ADR 7](adr/0007-human-made-images.md) records the owner's stance: art stays
human-made, so neither the project nor the app generates images.

### 2026-12-13: No pushes to a PR the owner was told is ready
The owner merged the M3b/M4 code tour (#37) a moment before the agent pushed an update to
it, so the update missed the merge. Once a PR is reported ready, the agent doesn't push to
it again without saying so in the same message ("PR #N changed, don't merge yet").

### 2026-12-19: 1.0 needs Linux QA
Linux QA has been optional since the Linux builds started, and some Linux sections were left
unticked. The owner wants 1.0 to ship with both the Windows and the Linux build feature-tested
and complete, so before the 1.0 release every QA checklist's Linux section is ticked too,
including the old ones (`docs/WORKFLOW.md`). Releases before 1.0 keep it optional.

### 2026-12-25: A milestone added before 1.0 from testing
While making the app icon, the owner asked how to save the project and found there was no way:
closing the window lost every layer. The agent had planned project files for after 1.0, but
1.0 was already waiting on the free-form testing, and a meme editor that loses your work on
close is a gap people find fast. So the owner chose to add **M8 Project files** (#124) before 1.0.
Format compatibility came up first: the app is still changing, so how can a file saved now
still open later? The owner suggested a data-oriented format like a game's WAD file: store
each layer's settings and recreate the picture, storing pixels only where nothing else can
rebuild them. That's ADR 10. The agent added a sample file per format version to the tests,
so CI catches a change that breaks old projects. `docs/WORKFLOW.md` now says a gap found in
free-form testing can become a milestone before the release if the owner decides so.

### 2026-12-25: Free-form testing before 1.0
Every checklist was ticked on Windows, yet a day of making real things turned up three more:
the crop frame's memory climb (#115), Ctrl+C copying the whole meme rather than the layer
(#119), and a confusing region edge. Checklists test one feature at a time, as designed, so
they miss what goes wrong between features and what simply feels wrong. The owner chose to
hold 1.0 for a free-form pass: five different items, each with a short report on issue #121.
The agent sorts each finding into a fix, a question for the owner, or "fine as it is".
A checklist (`qa/pending/free-form-1-0.md`) makes the existing release gate enforce it.

### 2026-12-24: Linux-only QA checklists
The owner has no Windows touchpad, so the touchpad checklist became Linux only: its steps
moved under the Linux heading, with a note saying why (`docs/WORKFLOW.md`). The agent reworded
the checklist when asked and did not tick anything.

### 2026-12-21: M7 is split into one PR per item
M7 has about nine separate items, and the owner left the agent to work through them
overnight. Each item is its own small feature PR into `dev`, with its own QA file and code
review, linked to its M7 issue. The owner merges them in any order, and the agent resolves
any conflicts. Before starting, the agent asked the owner every open question at once
(touchpad, blank canvas, the text cap, pinning) and wrote the answers into the issues and
the SPEC.

### 2026-12-25: Plan, build and review in separate conversations
Most of the app was built in one conversation, two weeks long and close to its context limit. The
owner suspected that was behind some recent problems, so the crop memory bug (#115), which had
taken that conversation two fixes (#116, #117), was replayed: three fresh conversations got the old
code and only the bug report. **The result was mixed.**
- Two found a simpler fix that passed the check #116 fails (dragging the frame back and forth over the
  canvas edge). The third wrote nearly the same fix as #116 and failed the same way, so that mistake
  doesn't need a long conversation.
- The two simpler fixes still reallocated when a *layer* went back and forth over the edge, which #117
  handles.
- None of the three reported the situation it had missed, and neither did their `/code-review`.
- One noticed that the benchmark's crop step (#106) had never moved the frame: its handle was
  under a side panel.

The slow copy and paste (#129) wasn't caused by the long conversation either: the setting behind it
dates from the first scaffold. So the common cause was situations and assumptions nobody listed or
checked, more than the length of the conversation. Separate conversations are still worth trying, because
they force what matters into the repo, but the plan's lists are the part aimed at these bugs.

Now each feature or hard bug has a Plan, a Build and a Review conversation
(`docs/WORKFLOW.md`). The owner uses a similar process at work and named its weak spot: a good
plan can still be misunderstood by Build, or turn out wrong once building starts, and Review can lack
context. So the plan separates what was verified from what was assumed, Build reads the plan back and
checks the assumptions before writing code, a wrong plan goes back to Plan instead of being worked
around, and Review gets the log of what changed and why.
