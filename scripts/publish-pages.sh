#!/usr/bin/env bash
# Publish dist/ to the gh-pages branch.
#
# GitHub Pages then serves it with no account, no sign-in and no build step on
# their side. The branch is orphaned and force-pushed each time: it holds only
# the built site, never source, so its history is disposable by design.
#
# Usage: ./scripts/publish-pages.sh

set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

echo "Building..."
node build.mjs

work="$(mktemp -d)"
trap 'git worktree remove --force "$work" 2>/dev/null || true; rm -rf "$work"' EXIT

# A detached worktree keeps the main checkout untouched if anything below fails.
git worktree add --detach --quiet "$work"
(
  cd "$work"
  # A throwaway branch name, so re-running does not collide with the local
  # gh-pages left behind by the previous run. The push names the real branch.
  git checkout --orphan "pages-build-$$" --quiet
  git rm -rqf . >/dev/null 2>&1 || true
  cp -R "$repo_root/dist/." .
  touch .nojekyll          # serve files verbatim, no Jekyll pass
  git add -A
  git -c commit.gpgsign=false commit -q -m "Publish $(date -u +%Y-%m-%dT%H:%MZ)"
  git push --force --quiet origin "HEAD:refs/heads/gh-pages"
)
# The temporary branch lives on after the worktree goes; drop it.
git branch -D "pages-build-$$" --quiet 2>/dev/null || true

echo "Pushed to gh-pages."
echo "If Pages is not on yet: repo Settings > Pages > Source: Deploy from a branch > gh-pages / (root)."
