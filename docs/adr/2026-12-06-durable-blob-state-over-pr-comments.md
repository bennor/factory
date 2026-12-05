# Durable private Blob state for run locks and CI attempt counters

- **Date:** 2026-12-06
- **Status:** Accepted
- **Scope:** Durable workflow state (`agent/lib/factory/lock.ts`, `agent/lib/blob.ts`)

## Context

Counting CI-fix attempts by parsing bot comments on a pull request thread is fragile and exposed to comment editing or race conditions. Similarly, duplicate label webhook events can start overlapping runs for the same issue unless concurrency is guarded by an atomic lock.

## Decision

Store per-target run locks (`locks/<repo>/<mode>-<targetId>.json`), per-run branch pins (`pins/<repo>/<sessionId>.json`), and CI-fix attempt counters (`ci-attempts/<repo>/pr-<number>.json`) in private Vercel Blob (with an in-memory fallback for local tests/dev). Enforce atomic lock acquisition with stale-lock TTL expiration and release in a workflow `finally` block. Cap automated CI-fix attempts strictly at 2 in runtime code. Scope handoff artifacts to `artifacts/<sessionId>/<kind>-<random>.md` and enforce `ctx.session.id` ownership in `read_artifact`.

## Alternatives considered

- Parsing PR comments for attempt counts: rejected because comments are not atomic and can be edited or deleted.

## Consequences and security impact

- Concurrent runs on the same issue or pull request fail closed cleanly (`already_in_progress`).
- Cross-session artifact reads are rejected at runtime.
