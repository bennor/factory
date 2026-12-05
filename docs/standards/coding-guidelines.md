# Coding Structure and Decomposition Guidelines

These guidelines keep the factory readable, auditable, and easy for both engineers and coding agents to maintain.

## Workflow readability cap

- Keep `agent/tools/factory.ts` (and any `"use workflow"` entry point) to roughly 80-140 lines (1-2 pages).
- A workflow file contains only input schema, top-level control flow, stage transitions, loop caps, and cleanup orchestration.
- Keep inline prompt strings, GitHub REST payload builders, diff-gate logic, lock handling, and Markdown renderers out of workflow files. Place each step and action in its own file under `agent/lib/factory/`.

## Domain-first decomposition

Group modules by subsystem instead of catch-all `utils.ts` or `helpers.ts` files:

- `agent/lib/repos.ts`: multi-repo allowlist parsing, validation, and repo-scoped naming.
- `agent/lib/github/`: typed GitHub REST client, token leases, egress rules, signed push, sandbox init, and webhook hooks.
- `agent/lib/factory/`: workflow types, branch pinning, Blob locks, prompt/PR builders (`prompts/`), and `"use step"` functions (`steps/`).
- `agent/lib/triage/`: decision-model triage and CI failure diagnosis.
- `agent/lib/stations/`: station output schemas and result extraction.
- `agent/lib/evidence/`: browser screenshot capture upload and compliance manifest formatting.

## File cohesion and private helper colocation

- Aim for 1-3 public exports and under roughly 200 lines per module.
- Keep single-file, non-reused helpers in the same file below the exported entry points (stepdown order).
- Extract a helper into its own module once reused across two files or when it represents a distinct security boundary.

## Naming conventions

- Use kebab-case filenames named for the domain concept (`diff-gate.ts`, `run-lock.ts`, `pr-body.ts`). Eve tool slot files under `agent/tools/` keep snake_case to match model tool names.
- Use verb-noun names for side-effectful functions (`fetchIssue`, `verifyPushedDiff`, `publishDraftPr`, `acquireRunLock`).
- Use plain predicate or transform names for pure functions (`isAllowedRepo`, `buildBranchName`, `renderPullRequestBody`).
- Give every `"use step"` function a clear domain name because Workflow traces and retries surface function names directly.

## Security and testing invariants

- Every trust boundary change requires an ADR in `docs/adr/YYYY-MM-DD-<slug>.md` and an offline unit test in `tests/`.
- Never leave a manual file inventory or ADR index table in `README.md` or `docs/architecture/`.
