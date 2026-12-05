# AGENTS.md

Operational guidance for coding agents working in this repository.

## Before editing

1. Read `docs/standards/coding-guidelines.md` and the relevant domain doc under `docs/architecture/` and any applicable ADR under `docs/adr/` before changing a subsystem.
2. Read the relevant `node_modules/eve/docs/` guide before using or changing eve framework APIs. Do not guess framework signatures.
3. Write or supersede a dated ADR at `docs/adr/YYYY-MM-DD-<slug>.md` whenever changing trust boundaries, auth, sandbox egress, token scopes, workflow stages, integrations, or extensions.

## Architecture and modularity rules

- Keep `agent/tools/factory.ts` within roughly 80-140 lines (1-2 pages) containing only input schema, top-level control flow, stage transitions, loop caps, and cleanup.
- Place every step, prompt builder, PR body renderer, lock helper, diff gate, and GitHub REST operation in its own focused file under `agent/lib/factory/` or `agent/lib/github/`.
- Aim for 1-3 public exports and under roughly 200 lines per module. Never create catch-all `utils.ts` or `helpers.ts` files.
- Never add manual file trees or ADR index tables to `README.md` or `docs/architecture/`.

## Setup and verification commands

```bash
pnpm install        # install dependencies (Node 24.x)
pnpm dev            # eve dev local TUI
pnpm run check      # ultracite (Biome) lint and format check
pnpm run fix        # ultracite auto-fix
pnpm run typecheck  # tsc (no emit)
pnpm test           # vitest deterministic offline suite
pnpm run discovery  # fail unless eve info --json is ready with 0 errors and 0 warnings
pnpm run validate   # check + typecheck + test + discovery
pnpm run build      # eve build
eve deploy          # deploy to Vercel production
```

## Security invariants

- Never weaken multi-repo allowlist validation (`FACTORY_REPOS`), fail-closed webhook guards, per-run branch pinning, server-side diff gates, two-phase deny-all egress, signed commits, or hardcoded `draft: true` PR creation.
- Never re-enable a root sandbox, root shell, `write_file`, `edit_file`, or built-in `agent` tool on the root dispatcher.
- Keep `analyst` and `reviewer` strictly read-only (`write_file` and `edit_file` disabled via `disableTool()`).
- Keep `implementer` and `reviewer` on different model vendors in `agent/lib/models.ts`.
- Never put real GitHub tokens or Vercel Blob tokens inside any sandbox environment.
- Never commit secrets, `.env*`, `node_modules`, or build output (`.eve`, `.vercel`, `.output`).

## Before committing

- `pnpm run validate` passes with zero errors and zero warnings.
- Every trust-boundary or security-gate change has a deterministic offline test under `tests/`.
