# Isolate subagent station blobs and enforce origin reads on Blob state

- **Date:** 2026-12-06
- **Status:** Accepted
- **Scope:** Run persistence and live subagent observability (`agent/lib/factory/run-store.ts`, `agent/lib/factory/run-record.ts`, `agent/lib/factory/station-hook.ts`, `agent/subagents/*/hooks/record-station-run.ts`)

## Context

The root orchestrator remains inside its first turn while the `factory` workflow runs (5 to 8 minutes), so Vercel Agent Runs displays Turn in Progress on the root session until the pipeline completes. To give live visibility during execution, subagent lifecycle hooks (`session.started`, `turn.settled`) record each child station's own Eve session ID, model, and Agent Runs link.

Initially, both subagent hooks and `factory.ts` patched the single `factory-runs/<runId>.json` blob, and `@vercel/blob`'s `get()` defaulted to `useCache: true` (CDN cache). Concurrent read-modify-write calls read stale CDN snapshots, dropping newly saved `analysis` plans and timeline events and leaving finished stations stuck in `running`.

## Decision

1. Pass `useCache: false` on every Vercel Blob `get()` in `agent/lib/factory/run-store.ts` so all reads fetch strongly consistent origin state.
2. Write subagent lifecycle records to isolated per-session blobs at `factory-stations/<runId>/<stationSessionId>.json` (resolved via a reverse lookup at `factory-sessions/<rootSessionId>.json`) so subagent hooks never write to `factory-runs/<runId>.json`.
3. Merge isolated station blobs monotonically on read (`mergeStationRunLists` plus deterministic `completeStation` in `factory.ts`) so a completed station never regresses to `running`.

## Alternatives considered

- Introducing an external relational database for run telemetry: rejected to keep infrastructure strictly on Vercel Blob with zero external DB credentials or migrations.

## Consequences and security impact

- Eliminates lost workflow updates (`analysis`, `implementation`, `events`) and stale station statuses during active runs.
- Each subagent's Agent Run link becomes inspectable as soon as that station's turn settles, without waiting for the root workflow turn to finish.
