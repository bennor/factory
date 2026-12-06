# Cancel runs on issue/PR close and allow Passport-authenticated run deletion

- **Date:** 2026-12-06
- **Status:** Accepted
- **Scope:** Run lifecycle, webhook cancellation, and dashboard mutation (`agent/lib/factory/steps/check-issue-open.ts`, `agent/tools/factory.ts`, `agent/lib/github/hooks.ts`, `agent/lib/factory/run-status.ts`, `agent/lib/factory/run-store.ts`, `apps/web/app/api/runs/[id]/route.ts`)

## Context

1. Closing a GitHub issue mid-run previously left the active workflow running through remaining station passes and sandboxes, and closing a draft pull request without merging (or closing an issue) left dashboard tasks stuck in `Awaiting review`.
2. Operators testing and demonstrating the factory needed a safe way to delete stale or cancelled run records from the dashboard without editing private Vercel Blob directly.

## Decision

1. Add `"cancelled"` to `RunStatus` and `FactoryWorkflowOutcome`. Reconcile open PRs and open issues in `syncOpenPullRequestStates` and `resolveRunStatus` so merged PRs transition to `completed` (`Closed (Merged)`), while closed unmerged PRs and closed issues transition to `cancelled` (`Cancelled`).
2. Handle `issues.closed` in `agent/lib/github/hooks.ts` to mark open Blob runs for that issue as `cancelled` immediately without starting a session, and guard every major workflow stage in `agent/tools/factory.ts` with `isIssueStillOpen()` (`agent/lib/factory/steps/check-issue-open.ts`) so closing an issue halts an active run at the next step boundary and releases its lock in `finally`.
3. Add `deleteRun()` (`agent/lib/factory/run-store.ts`) and a Passport-authenticated `DELETE /api/runs/[id]` route (`apps/web/app/api/runs/[id]/route.ts`) backed by explicit inline UI confirmation on `/` and `/runs/[id]`. The dashboard remains strictly non-mutating with respect to GitHub repositories and running sandboxes; its sole write operation is deleting Blob run records (`factory-runs/<id>.json` and `factory-stations/<id>/*`).

## Alternatives considered

- Keeping the dashboard strictly read-only and requiring manual CLI Blob deletion: rejected because operators need quick cleanup with confirmation during demos and day-to-day triage.
- Terminating sandbox containers out-of-band on `issues.closed`: deferred because checking `isIssueStillOpen()` at each deterministic stage boundary stops further LLM/sandbox work cleanly while guaranteeing `finally` lock cleanup.

## Consequences and security impact

- `DELETE /api/runs/[id]` enforces the same dual Vercel Passport lock (`apps/web/proxy.ts` plus route-level `getDashboardIdentity()` verification) and `isSafeRunId()` path validation as `GET`.
- Closing an issue or unmerged PR immediately reflects on the Runs board (`Refresh` forces live sync via `?force=1`) and hides the item under the default-unchecked `Include completed` filter.
