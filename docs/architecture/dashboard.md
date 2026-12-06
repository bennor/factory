# Web Dashboard Architecture

The operational web UI lives under `apps/web/` and deploys alongside the Eve agent in one Vercel Services project (`vercel.ts` using `export default await withEve(...)`). It never mutates GitHub repositories or sandboxes; its only write action is Passport-authenticated deletion of Blob run records (`DELETE /api/runs/[id]`).

## Service routing

- `/eve/v1/*` routes directly to the `eve` service (GitHub webhooks, Eve HTTP API, Workflow execution).
- All other paths route to the `web` service (`apps/web/`, Next.js 16 built with `--webpack` so `experimental.extensionAlias` resolves the shared `.js`-suffixed TypeScript modules under `agent/lib/`).
- Project Framework Preset on Vercel must be `services` with `skewProtectionMaxAge: 0` so sub-requests never route to stale pre-services deployments.

## Authentication (Vercel Passport)

- `apps/web/proxy.ts` enforces `@vercel/passport` verification on every non-agent, non-static request and returns HTTP `401` with `Cache-Control: no-store` when unauthenticated.
- Every Server Component (`/`, `/repositories`, `/runs/[id]`) and API route (`/api/runs`, `/api/runs/[id]`, `/api/evidence`) independently re-verifies `getDashboardIdentity()` as defense in depth.

## Pages and data flow

- **`/` (Runs):** Polls `GET /api/runs` every 10 seconds (and forces live GitHub reconciliation on manual Refresh via `?force=1`), reconciling open PRs and open issues against GitHub (`syncOpenPullRequestStates`) so merged PRs move to `Closed (Merged)`, closed unmerged PRs and closed issues move to `Cancelled`, collapses repeated runs sharing `(repo, issueNumber)` into a single work item anchored on the active or latest run (`apps/web/lib/work-items.ts`), shows a 5-step geometric `PipelineBar`, hides completed/cancelled items by default behind an unchecked `Include completed` filter, supports Passport-protected deletion (`DELETE /api/runs/[id]`) with confirmation, and provides expandable attempt history plus grouping (`Status`, `Repository`, `Type`, `All`) and filtering.
- **`/repositories`:** Lists all repositories configured in `FACTORY_REPOS` with live issue, active, awaiting-review, and total run counts plus direct GitHub links.
- **`/runs/[id]`:** Polls `GET /api/runs/[id]` every 5 seconds while `status === "running"`, displays the 5-step pipeline bar (`Triage · Plan · Build · Review · Approve`), issue attempt switcher, Root Agent Run link, a confirmed `Delete run` action, a `Work so far` two-column numbered step ledger with per-step 1-paragraph summaries generated best-effort by `google/gemini-3.8-flash` (`agent/lib/factory/summarize-run.ts`, `thinkingBudget: 0`), the chronological `Subagent runs` table (with per-station model IDs, pass labels, direct subagent run links, and collapsed-by-default expandable per-subagent detail rows), live GitHub checks, a 2-column uniform-height `VisualGallery` with click-to-inspect scrollable lightbox (`Esc` / arrow navigation), and pipeline timeline.
- **Preview deployment resolution (`agent/lib/factory/run-status.ts`):** Resolves live PR previews in three tiers: (1) GitHub Deployments (`deployments:read`), (2) structured `vercel[bot]` PR comments (`[vc]:` payload / `[Preview](...)`), and (3) `Vercel` commit statuses, caching discovered preview URLs back onto the run record.

## Design system

- Styled strictly with the published `vercel-brand.css` foundation (bundled in `apps/web/app/layout.tsx`) and Geist Sans / Geist Mono per `https://vercel.com/design.md`.
- Follows the viewer's OS light/dark preference automatically (`viewport: { colorScheme: "light dark" }` and `vercel-brand.css` `prefers-color-scheme: dark`) with no manual theme toggle.
- Shares a single geometric sawtooth factory SVG across `apps/web/app/icon.svg` and the `SiteShell` masthead, with a footer link to the factory repository (`FACTORY_SOURCE_URL`, defaulting to `https://github.com/bennor/factory`).
