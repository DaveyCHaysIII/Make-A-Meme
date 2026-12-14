#!/usr/bin/env bash
# Applies the branch protection described in docs/WORKFLOW.md. Needs `gh` logged in with
# admin rights on the repo. Usage: scripts/setup-branch-protection.sh OWNER/REPO
set -euo pipefail
repo="${1:?usage: $0 OWNER/REPO}"

common='"Lint, typecheck, unit tests","Playwright (golden images)","Rust (clippy)","Windows build","Linux build"'

protect() {
  local branch="$1" checks="$2"
  gh api -X PUT "repos/$repo/branches/$branch/protection" --input - <<JSON
{
  "required_status_checks": { "strict": true, "contexts": [$checks] },
  "enforce_admins": true,
  "required_pull_request_reviews": { "required_approving_review_count": 0 },
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false,
  "required_linear_history": false
}
JSON
  echo "protected $branch"
}

protect dev "\"qa-attached\",$common"
protect main "\"source-is-dev\",\"qa-complete\",\"version-is-new\",\"readme-updated\",$common"

gh label create no-qa --repo "$repo" --color cccccc \
  --description "Changes nothing a person could test (docs, CI); skips the qa-attached gate" 2>/dev/null || true
gh label create milestone --repo "$repo" --color 5865f2 --description "A milestone from docs/SPEC.md" 2>/dev/null || true
