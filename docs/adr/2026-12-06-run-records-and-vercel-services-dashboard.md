# Run records and Vercel Services dashboard

- **Date:** 2026-12-06
- **Status:** Accepted
- **Scope:** Observability UI and run persistence (`vercel.ts`, `apps/web/`, `agent/lib/factory/run-*.ts`)

## Context

Operators and engineering leaders evaluating the software factory need a clear, restrained web view showing active and historical tasks across allowlisted repositories, including task type, pipeline stage, diff-gate status, visual verification screenshots, live GitHub PR checks, Vercel Preview Deployment URLs, and deep links to Vercel Agent Runs.

## Decision

Store one JSON run record per workflow execution in private Vercel Blob under `factory-runs/<runId>.json`, written best-effort from workflow steps so storage errors never block delivery. Mount a Next.js 16 read-only dashboard at `apps/web/` alongside the Eve agent using `withEve` in root `vercel.ts` (Vercel Services preset), styled strictly with Vercel's published `vercel-brand.css` foundation and Geist typography per `https://vercel.com/design.md`. Resolve live GitHub PR state, Preview Deployments, and Check Runs on demand for detail views and proxy private evidence screenshots through `/api/evidence` so private Blob credentials and assets never become public.

## Alternatives considered

- Storing run state in an external Postgres database: rejected because private Vercel Blob already backs run locks, branch pins, and artifacts with zero extra infrastructure.

## Consequences and security impact

- `/eve/v1/*` routes directly to the Eve agent service while `/` and `/runs/[id]` serve the read-only dashboard on the same Vercel deployment.
- Private screenshot evidence renders inline in the authenticated dashboard without exposing a public Blob store.
