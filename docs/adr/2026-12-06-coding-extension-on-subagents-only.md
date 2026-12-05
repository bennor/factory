# Mount coding extension on coding subagents only with read-only locks

- **Date:** 2026-12-06
- **Status:** Accepted
- **Scope:** Subagent extensions (`agent/subagents/{analyst,implementer,reviewer}/`)

## Context

Eve's built-in `eve/extensions/code` improves coding reliability by steering models toward built-in file tools and loading repository `AGENTS.md` project instructions. However, mounting it on the root dispatcher would conflict with our no-sandbox root boundary, and mounting it unconditionally on `analyst` and `reviewer` would risk allowing those read-only stations to modify files.

## Decision

Mount `eve/extensions/code` (`code({})`) only on `analyst`, `implementer`, and `reviewer`. Disable `write_file` and `edit_file` explicitly on `analyst` and `reviewer` via `disableTool()`. During `factoryInit()`, copy `AGENTS.md` (or `CLAUDE.md`) from the trusted default branch to `/workspace/` so project instructions load reliably, and never overwrite `/workspace/AGENTS.md` from an unreviewed feature branch on `reviewer`.

## Alternatives considered

- Mounting `eve/extensions/code` at the root agent: rejected because root has no sandbox and never edits code.

## Consequences and security impact

- Coding stations inherit Eve's benchmarked coding conventions while `analyst` and `reviewer` remain structurally read-only.
- Prompt injection added to a feature branch's `AGENTS.md` cannot hijack `reviewer` instructions.
