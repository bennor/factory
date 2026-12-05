# Triggers and Compliance Evidence

## Triggers

- **Issue label (`FACTORY_LABEL`, default `factory`):** Maintainer applies the label on an allowlisted repository. Starts an unattended `mode: "issue"` workflow run.
- **Failed CI on factory branch:** A `check_suite` completes with `failure` on a `factory/*` branch on an allowlisted repository. Starts an unattended `mode: "ci_fix"` run (capped at 2 attempts).
- **Trusted issue mention:** An owner, member, or collaborator mentions `@<botName>` on a non-PR issue thread in an allowlisted repository.
- **Local dev TUI:** Interactive local testing via `pnpm dev`.

## Automated verification and compliance evidence

Every approved draft pull request includes:

- Problem statement and verbatim analyst acceptance criteria with reviewer pass/fail judgements.
- Diff-gate verification summary (pinned `headSha`, files/lines changed, protected-path and secret-scan pass).
- Independent visual proof captured by `reviewer` via `@agent-browser/eve` headless Chromium against `localhost` inside the deny-all sandbox, uploaded to Vercel Blob from the app runtime and embedded directly in the PR description.
- A structured JSON compliance evidence manifest (`factory-evidence-v1`) recording repository, issue number, branch, reviewed SHA, model vendors, diff-gate checks, screenshot URLs, and workflow session ID so downstream enterprise SDLC or SIEM pipelines can ingest assurance evidence centrally.
