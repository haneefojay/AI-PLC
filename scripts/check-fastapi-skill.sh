#!/usr/bin/env sh
# Fail when the FastAPI skill is not installed. Run by `make check` and CI after `uv sync`.
set -eu

cd "$(dirname "$0")/.."

for dir in .claude/skills .agents/skills; do
  skill="$dir/fastapi/SKILL.md"
  if [ ! -e "$skill" ]; then
    echo "FastAPI skill missing: $skill does not resolve." >&2
    echo "Run: uv sync --all-packages && uvx library-skills install --skill fastapi --yes --claude" >&2
    exit 1
  fi
  if ! grep -q '^name: fastapi$' "$skill"; then
    echo "FastAPI skill at $skill has an unexpected name field." >&2
    exit 1
  fi
done

echo "FastAPI skill installed."
