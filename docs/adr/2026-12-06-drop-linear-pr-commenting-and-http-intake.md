# Drop Linear, pull request summary commenting, and HTTP intake

- **Date:** 2026-12-06
- **Status:** Accepted
- **Scope:** Channels, connections, and trust predicates (`agent/channels/`, `agent/lib/trust.ts`)

## Context

The template ships with Linear integration, an `onPullRequest` summary-comment flow that processes untrusted external pull requests, and an HTTP intake API. Each unused surface adds credentials, webhook routes, trust classes, and prompt-injection attack paths.

## Decision

Remove Linear (`agent/channels/linear.ts`, `agent/connections/linear.ts`, `github-linear-bridging` skill), remove pull request summary commenting (`onPullRequest`, `stampSummary`, PR comment mentions), and remove the HTTP intake API (`agent/channels/intake.ts`). Restrict factory triggers strictly to allowlisted GitHub repositories via maintainer-applied issue labels, failed CI checks on `factory/*` draft pull requests, and trusted issue mentions.

## Alternatives considered

- Keeping Linear and HTTP intake disabled via environment flags: rejected because dead auth code and routes still expand maintenance and audit scope.

## Consequences and security impact

- Eliminates the highest-risk untrusted input path (arbitrary contributor PR diffs) and removes extra OAuth/bearer token surfaces.
- Simplifies caller trust to trusted maintainers, unattended factory runs, and local dev sessions.
