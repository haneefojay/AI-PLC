# Vendored skills

Third-party skills copied into this repository so every session loads the same
version. Do not edit them in place; update by re-copying from upstream at a new
commit and updating this table.

| Skill | Upstream | Commit | Licence |
| --- | --- | --- | --- |
| `ui-ux-pro-max` | github.com/nextlevelbuilder/ui-ux-pro-max-skill (`.claude/skills/ui-ux-pro-max`) | `a998fdd` (2026-12-17) | MIT, see `ui-ux-pro-max/LICENSE` |
| `frontend-design` | github.com/anthropics/skills (`skills/frontend-design`) | `c82f95b` (2026-12-04) | Apache-2.0, see `frontend-design/LICENSE.txt` |

Reviewed on import: `ui-ux-pro-max` scripts use the Python standard library only
and make no network calls; both `SKILL.md` files contain design guidance only.

## Library skills (linked, not vendored)

`fastapi` in `.claude/skills/` and `.agents/skills/` is a relative symlink to the official
skill shipped inside the installed FastAPI package, so it always matches the FastAPI version
in `uv.lock`. It resolves after `uv sync`. Re-link with:

```sh
uvx library-skills install --skill fastapi --yes --claude
```

## Project skills

Project skill written for this repository: `ai-plc-ui` (UI rules). The `/start-phase` command
lives in `.claude/commands/start-phase.md`. Further project-specific skills (Structured Text style, ladder model, plant authoring)
are added next to these as their specs are written (see `docs/roadmaps/`).
