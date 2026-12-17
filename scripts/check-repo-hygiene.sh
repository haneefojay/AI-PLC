#!/bin/sh
# CI check for pull requests: branch name, PR text, commit authorship and
# commit messages must follow AGENTS.md, Part 1.
#
# Usage: check-repo-hygiene.sh <base-sha> <head-sha> <branch>
# PR title and body are read from $PR_TITLE and $PR_BODY.

set -u
base=$1 head=$2 branch=$3
AUTHOR="Ojutalayo Haneef Abiola <112475990+haneefojay@users.noreply.github.com>"
DENY='co-authored-by|claude|anthropic|generated (with|by) (ai|an ai)'
fail=0

err() { echo "::error::$*"; fail=1; }

# Dependabot and other bots are exempt from authorship and branch-name rules.
case "$branch" in
  dependabot/*) echo "Bot branch; skipping authorship checks."; exit 0 ;;
esac

if ! printf '%s' "$branch" | grep -Eq '^(feature|fix|refactor|test|docs|chore|ci|build|perf|spike|release)/[a-z0-9][a-z0-9._-]*$'; then
  err "Branch '$branch' must use an allowed prefix and kebab-case name."
fi
if printf '%s' "$branch" | grep -Eiq 'claude|anthropic|copilot|cursor|codex|(^|/)ai/|agent/'; then
  err "Branch '$branch' contains a tool or assistant name."
fi

if printf '%s\n%s\n' "${PR_TITLE:-}" "${PR_BODY:-}" | grep -Eiq "$DENY|🤖"; then
  err "PR title or description contains tool attribution."
fi

bad=$(git log --format='%h %an <%ae> | %cn <%ce>' "$base..$head" | grep -v -F "$AUTHOR | $AUTHOR" || true)
if [ -n "$bad" ]; then
  err "Commits not authored and committed by the project author:"
  printf '%s\n' "$bad"
fi

for sha in $(git rev-list "$base..$head"); do
  if git log -1 --format='%B' "$sha" | grep -Eiq "$DENY"; then
    err "Commit $(git rev-parse --short "$sha") message contains attribution."
  fi
done

[ "$fail" -eq 0 ] && echo "Repository hygiene checks passed."
exit "$fail"
