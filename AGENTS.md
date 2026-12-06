# AGENTS.md

Operational guidance for coding agents working in this repository.

## Before editing

1. Read `docs/standards/coding-guidelines.md`, the relevant domain doc under `docs/architecture/`, and any applicable ADR under `docs/adr/` before changing a subsystem.
2. Read the relevant `node_modules/eve/docs/` guide before using or changing eve framework APIs. Do not guess framework signatures.

## Architectural Decision Records (ADRs) and documentation maintenance

- **Every significant architectural decision MUST be logged in a dated ADR** at `docs/adr/YYYY-MM-DD-<slug>.md` using `docs/adr/TEMPLATE.md` in the same commit as the change (or supersede an existing ADR by updating its Status to `Superseded by <filename>`).
- Significant architectural decisions include any change to:
  - Trust boundaries, authentication (such as Vercel Passport), or webhook authorization
  - Sandbox egress policies, token scopes, or credential brokering
  - Workflow stages, loop caps, triage/clarification rules, or model vendor routing
  - Persistence layout or caching guarantees (Blob prefixes, `useCache`, run records, station hooks, memory)
  - Service topology (`vercel.ts`, `apps/web/`, routing, or deployments)
  - Integrations, extensions, or compliance evidence artifacts
- **Keep supporting documentation in sync in the same commit:** whenever architecture, workflow stages, environment variables, commands, or observable behaviour change, update the affected files among `README.md`, `docs/architecture/*.md` (including Mermaid flow diagrams), `.env.example`, and this `AGENTS.md`.
- Never add manual file trees or ADR index tables to `README.md` or `docs/architecture/`.

## Architecture and modularity rules

- Keep `agent/tools/factory.ts` readable and focused on input schema, top-level control flow, stage transitions, loop caps, and cleanup.
- Place every step, prompt builder, PR body renderer, lock helper, diff gate, discussion parser, run-record helper, and GitHub REST operation in its own focused file under `agent/lib/factory/` or `agent/lib/github/`.
- Aim for 1-3 public exports and under roughly 200 lines per module. Never create catch-all `utils.ts` or `helpers.ts` files.
- Keep `agent/lib/factory/run-record.ts`, `run-links.ts`, `discussion.ts`, and `apps/web/lib/work-items.ts` pure and free of runtime I/O so they stay unit-testable and shareable with the dashboard.

## Setup and verification commands

```bash
pnpm install        # install dependencies (Node 24.x)
pnpm dev            # eve dev local TUI
pnpm run dev:web    # Next.js dashboard (apps/web, --webpack)
pnpm run dev:mock   # dashboard with sample data (no Blob or GitHub credentials required)
pnpm run check      # ultracite (Biome) lint and format check
pnpm run fix        # ultracite auto-fix
pnpm run typecheck  # tsc over agent/tests and apps/web
pnpm test           # vitest deterministic offline suite
pnpm run discovery  # fail unless eve info --json is ready with 0 errors and 0 warnings
pnpm run build      # eve build
pnpm run build:web  # next build apps/web --webpack
pnpm run validate   # check + typecheck + test + discovery
vercel --prod       # deploy Vercel Services (web + eve) to production
```

## Security and data invariants

- Never weaken multi-repo allowlist validation (`FACTORY_REPOS`), fail-closed webhook guards, per-run branch pinning, server-side diff gates, two-phase deny-all egress, signed commits, or hardcoded `draft: true` PR creation.
- Never re-enable a root sandbox, root shell, `write_file`, `edit_file`, or built-in `agent` tool on the root dispatcher.
- Keep `analyst` and `reviewer` strictly read-only (`write_file` and `edit_file` disabled via `disableTool()`).
- Keep `implementer` and `reviewer` on different model vendors in `agent/lib/models.ts`.
- Never put real GitHub tokens or Vercel Blob tokens inside any sandbox environment.
- Keep Vercel Passport gating enforced in `apps/web/proxy.ts` and in every dashboard page and API route; fail closed on Vercel deployments (`development: false`, `identity.verified === true`).
- Keep `BLOB_READ_WRITE_TOKEN` pointed at a private Blob store; use `EVIDENCE_READ_WRITE_TOKEN` strictly for reviewer PNG screenshots.
- Always pass `useCache: false` on mutable Vercel Blob `get()` calls in `agent/lib/factory/run-store.ts`, and keep subagent hook writes isolated under `factory-stations/<runId>/<sessionId>.json`.
- Never commit secrets, `.env*`, `node_modules`, or build output (`.eve`, `.vercel`, `.output`, `.next`).

## Before committing

- `pnpm run check`, `pnpm run typecheck`, `pnpm run build:web` (when `apps/web` or shared types changed), targeted `vitest` suites, and `pnpm run discovery` all pass with zero errors and zero warnings.
- Every trust-boundary, security-gate, or pure state-transition change has a deterministic offline test under `tests/`.
- Any significant architectural decision has a dated ADR under `docs/adr/` and matching updates in `docs/architecture/` and `README.md`.
