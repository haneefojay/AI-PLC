#!/usr/bin/env sh
# Session start hook: make sure the FastAPI skill is installed, in cloud and local sessions.
#
# The skill ships inside the FastAPI package, and .claude/skills/fastapi links to it. The link
# resolves only after `uv sync`, so a fresh checkout starts with a broken link. This script
# installs it when missing and tells the agent where the skill is. It never blocks the session.
set -u

cd "${CLAUDE_PROJECT_DIR:-$(dirname "$0")/..}" || exit 0

skill=.claude/skills/fastapi/SKILL.md

if [ ! -e "$skill" ]; then
  if command -v uv >/dev/null 2>&1; then
    uv sync --all-packages --locked --quiet >&2 || uv sync --all-packages --quiet >&2
    uvx library-skills install --skill fastapi --yes --claude >&2
  else
    echo "uv is not installed, so the FastAPI skill could not be installed." >&2
  fi
fi

if [ -e "$skill" ]; then
  echo "Project rule (AGENTS.md Part 3): backend work uses the FastAPI skill. For any backend"
  echo "phase or backend task, load the 'fastapi' skill (file: $skill) before writing code,"
  echo "and follow it throughout."
else
  echo "WARNING: the FastAPI skill is not installed ($skill does not resolve). Backend work"
  echo "requires it (AGENTS.md Part 3). Install it with: uv sync --all-packages &&"
  echo "uvx library-skills install --skill fastapi --yes --claude. Tell the developer if this"
  echo "fails; do not write backend code without the skill."
fi

exit 0
