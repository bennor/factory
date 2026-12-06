# Security Model

Every inbound issue body, comment, and repository diff is treated as untrusted text.

## Identity and caller trust

- Trust is stamped once at signed webhook dispatch (`agent/lib/trust.ts`).
- `onIssue` requires the labeler to hold at least `triage` repository permission, stamps the allowlisted `owner/repo` and issue number, and rewrites the principal to `AUTONOMOUS_PRINCIPAL`.
- `onCheckSuite` dispatches only for failed completed suites on allowlisted repositories and `factory/*` branches.
- `onComment` ignores pull request comments and accepts issue mentions only from `OWNER`, `MEMBER`, or `COLLABORATOR`.
- On unattended runs, `bindTarget` ignores model-supplied repo or issue numbers and reads strictly from server-stamped auth attributes.

## Credential isolation and token narrowing

- All GitHub tokens are minted per call via Vercel Connect; `tokenFallback` is hardcoded to `"none"`.
- Root REST steps mint `repo-read` (reads) or `repo-triage` (labels, issue comments, draft PR creation) scoped to the single target repository.
- Station shell commands never receive a write token.
- Implementer pushes are intercepted by the runtime, validated against the single pinned branch for the active run, and replayed through GitHub's Git Data API for signed commits under a single-command `repo-push` lease.
- Real tokens never enter a sandbox environment; placeholders are substituted at the Vercel Sandbox network firewall only on outbound GitHub requests.

## Two-phase sandbox egress

1. **Init phase (`factoryInit`):** Clone target repo under a single-command `repo-read` lease, run `FACTORY_SETUP_COMMAND` with package install scripts disabled and minimal stack registry egress.
2. **Execution phase:** Drop sandbox network policy to deny-all (`{ allow: {} }`) before handing control to the station LLM. Open GitHub hosts only for runtime-controlled `git fetch` or `git push` leases, and open `REGISTRY_HOSTS` only for `implementer`'s fixed-command `refresh-lockfile` tool (install scripts disabled, zero GitHub tokens), restoring deny-all in `finally`.

## Server-side diff gate and boot guards

- Before review, `verifyDiff` checks GitHub's compare API for non-empty commits, file cap (40 files), line caps (2,500 non-lockfile lines; 15,000 lockfile lines), forbidden protected paths (`.github/workflows/**`, `.github/actions/**`, `.gitmodules`, `AGENTS.md`, `CLAUDE.md`, symlink mode changes), and secret-pattern regexes.
- `assertProductionSafety()` refuses startup when `VERCEL_ENV === "production"` and unsafe overrides (`FACTORY_SANDBOX_EGRESS=open`, `FACTORY_ALLOW_INSTALL_SCRIPTS=1`, `FACTORY_ALLOW_WORKFLOW_CHANGES=1`) are set.

## Dashboard authentication and Blob isolation

- All dashboard pages (`/`, `/repositories`, `/runs/[id]`) and API endpoints (`/api/runs`, `/api/runs/[id]`, `/api/evidence`) enforce `@vercel/passport` verification in both `apps/web/proxy.ts` and each Server Component / route handler. On Vercel deployments (`production` and `preview`), `development: false` and `identity.verified === true` are mandatory; unauthenticated calls receive HTTP `401` with `Cache-Control: no-store`.
- Operational state (run records, isolated subagent station blobs, session reverse index, run locks, branch pins, CI counters, artifacts, and default memory) stays in a private Blob store (`BLOB_READ_WRITE_TOKEN`) read with `useCache: false`.
- Reviewer UI screenshots upload to a dedicated public Blob store (`EVIDENCE_READ_WRITE_TOKEN`) strictly from the app runtime after PNG magic-byte and path checks so images render inline in GitHub PR descriptions without exposing private operational state.
