# Factory

A security-hardened, multi-repo software factory built on [eve](https://eve.dev), Vercel Workflows, Vercel Sandbox, AI Gateway, and Vercel Connect.

## What it does

- **Takes in:** GitHub issues labelled `factory` (by a maintainer with triage permission) and red CI runs on `factory/*` draft pull requests across an explicit allowlist of repositories (`FACTORY_REPOS`).
- **Produces:** Independently reviewed, signed draft pull requests containing verbatim acceptance criteria, diff-gate verification results, live UI screenshots captured offline in a headless browser, and a structured JSON compliance evidence manifest.
- **Always stays with a human:** Marking a pull request ready for review, approving, and merging. The factory has no merge capability and hardcodes `draft: true`.

## Workflow

```text
GitHub label (factory) / Red CI on factory/*
   |
   v
Root Dispatcher (no sandbox, no shell) --> factory ("use workflow")
   |-- 1. bindTarget       (validate allowlisted repo, stamped issue ID, Blob lock)
   |-- 2. runTriage        (GitHub REST API + decide() -> duplicate | clarify | answer | pipeline)
   |-- 3. researcher       (optional, only when needs_research is true)
   |-- 4. analyst          (read-only checkout -> plan + pinned acceptance criteria)
   |-- 5. Review loop      (max 3 passes):
   |       implementer  -> signed push to single pinned factory/* branch
   |       verifyDiff   -> server-side SHA, protected paths, diff caps, secret scan
   |       reviewer     -> different model vendor, read-only, localhost Chromium screenshots
   |-- 6. publishDraftPr   (idempotent draft PR + screenshots + JSON compliance manifest)
   +-- 7. finally          (release Blob lock, retire unattended session)
```

## Security posture

- **No root sandbox or shell:** Root GitHub operations run as typed REST API steps with per-call narrowed Connect tokens (`tokenFallback` hardcoded to `"none"`).
- **Fail-closed multi-repo allowlist:** Webhooks and workflow calls outside `FACTORY_REPOS` are rejected before any session or sandbox starts.
- **Two-phase sandbox egress:** Package setup runs with install scripts disabled and minimal stack registries, then drops to deny-all (`{ allow: {} }`) before the station LLM runs.
- **Per-run branch pinning and signed commits:** The implementer can push only to the branch assigned to the active run, replayed through GitHub's Git Data API so commits are signed.
- **Independent visual verification:** The cross-vendor reviewer boots the app on localhost inside its deny-all sandbox, captures PNG screenshots via `@agent-browser/eve`, and uploads evidence from the app runtime.

## Local setup

Copy `.env.example` to `.env.local` and set at least `FACTORY_REPOS` (comma-separated `owner/repo` list) and `GITHUB_CONNECTOR`, then:

```bash
pnpm install
pnpm run validate
pnpm dev
```

## Documentation

- Engineering standards: [`docs/standards/coding-guidelines.md`](docs/standards/coding-guidelines.md)
- Architecture contracts: [`docs/architecture/`](docs/architecture/)
- Architecture Decision Records: [`docs/adr/`](docs/adr/)
