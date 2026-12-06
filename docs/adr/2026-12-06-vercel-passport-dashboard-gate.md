# Gate dashboard routes and APIs behind Vercel Passport

- **Date:** 2026-12-06
- **Status:** Accepted
- **Scope:** Web dashboard authentication (`apps/web/proxy.ts`, `apps/web/lib/auth.ts`, `apps/web/app/**`)

## Context

The read-only web dashboard reads private Vercel Blob run records and live GitHub pull request status using the deployment's credentials. Exposing dashboard pages or `/api/*` endpoints to unauthenticated callers would leak private issue text, branch names, and internal run metadata.

## Decision

Enforce Vercel Passport authentication (`@vercel/passport`) at two layers:
1. Next.js proxy middleware (`apps/web/proxy.ts`) checks `getDashboardIdentity(request)` on every non-agent, non-static request (`/((?!eve/|_eve_internal/|_next/static/|_next/image/|vercel-brand\.css|icon\.svg|favicon\.ico).*)`) and returns HTTP `401` with `Cache-Control: no-store` before any page component or API handler executes.
2. Every Server Component (`/`, `/repositories`, `/runs/[id]`) and API route (`/api/runs`, `/api/runs/[id]`, `/api/evidence`) independently verifies `getDashboardIdentity()` as a second lock.

On Vercel deployments (`VERCEL_ENV` is `production` or `preview`), `getIdentity(..., { development: false })` requires a cryptographically verified Passport token (`identity.verified === true`). Locally, `@vercel/passport` supplies a development identity unless `PASSPORT_REQUIRE_VERIFIED=1` is set.

## Alternatives considered

- Relying solely on Vercel Deployment Protection at the edge: rejected because defense in depth ensures unauthenticated callers cannot read private Blob data even if project-level protection settings are changed.

## Consequences and security impact

- Unauthenticated users cannot access any dashboard HTML or JSON API endpoint.
- Agent webhook routes (`/eve/v1/*`) are routed directly to the `eve` service in `vercel.ts` and excluded from `proxy.ts`.
