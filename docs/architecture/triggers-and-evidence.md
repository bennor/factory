# Triggers and Compliance Evidence

## Triggers

- **Issue label (`FACTORY_LABEL`, default `factory`):** Maintainer applies the label on an allowlisted repository. Starts an unattended `mode: "issue"` workflow run.
- **Issue closed (`issues.closed`):** Immediately marks open run records for that issue as `cancelled` in Blob without starting a session; active workflows also exit at the next `isIssueStillOpen` step boundary.
- **Failed CI on factory branch:** A `check_suite` completes with `failure` on a `factory/*` branch on an allowlisted repository. Starts an unattended `mode: "ci_fix"` run (capped at 2 attempts).
- **Trusted issue mention:** An owner, member, or collaborator mentions `@<botName>` on a non-PR issue thread in an allowlisted repository.
- **Local dev TUI:** Interactive local testing via `pnpm dev`.

## Automated verification and compliance evidence

Every approved draft pull request includes:

- Problem statement and verbatim analyst acceptance criteria with reviewer pass/fail judgements.
- Diff-gate verification summary (pinned `headSha`, files/lines changed, protected-path and secret-scan pass).
- Independent visual proof captured by `reviewer` via `@agent-browser/eve` headless Chromium against `localhost` inside the deny-all sandbox, uploaded from the app runtime to `EVIDENCE_READ_WRITE_TOKEN` (dedicated public Blob store, falling back to private Blob + `/api/evidence` proxy) and embedded inline in the PR description.
- A structured JSON compliance evidence manifest (`factory-evidence-v1`) recording repository, issue number, branch, reviewed SHA, model vendors, diff-gate checks, screenshot URLs, and workflow session ID so downstream enterprise SDLC or SIEM pipelines can ingest assurance evidence centrally.

## Live run observability

- Each workflow execution writes structured progress (`triage`, `classifier`, `research`, `analysis`, `implementation`, `passImplementations`, `diffGate`, `review`, `passReviews`, `stepSummaries`, `pr`, `screenshots`, `events`, and per-step model IDs) to `factory-runs/<runId>.json` in private Vercel Blob, with `google/gemini-3.8-flash` (`thinkingBudget: 0`) generating a best-effort 1-paragraph summary per completed step.
- Each subagent (`analyst`, `classifier`, `implementer`, `researcher`, `reviewer`) writes its own session ID, model, status, and Vercel Agent Runs deep link to `factory-stations/<runId>/<sessionId>.json` via `session.started` and `turn.settled` hooks so completed subagent runs are inspectable immediately while the root workflow is still running.
- The Passport-protected dashboard resolves live GitHub PR checks and Vercel Preview Deployment URLs via GitHub Deployments (`deployments:read`), structured `vercel[bot]` PR comments, and `Vercel` commit statuses.
