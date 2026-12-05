# Root sandbox removal and typed GitHub REST API steps

- **Date:** 2026-12-06
- **Status:** Accepted
- **Scope:** Root runtime and GitHub integration (`agent/lib/github/api.ts`, `agent/tools/factory.ts`)

## Context

In the baseline template, the root orchestrator runs `gh` CLI commands inside a root sandbox via a wrapped `bash` tool. Maintaining a root sandbox and shell command parser increases startup latency, complexity, and surface area when all root GitHub operations are deterministic API calls.

## Decision

Remove the root sandbox (`agent/sandbox.ts`), root `bash` tool, and root `turn.started` repository checkout. Execute all root GitHub reads and writes inside typed `"use step"` functions backed by `agent/lib/github/api.ts` using `fetch` against `https://api.github.com` and strictly narrowed per-call Vercel Connect installation tokens (`repo-read` and `repo-triage`, with `tokenFallback` hardcoded to `"none"`).

## Alternatives considered

- Keeping `gh` CLI execution in a root sandbox: rejected because it requires spawning a root microVM, parsing shell syntax, and managing body-file guards for operations that map directly to typed REST calls.

## Consequences and security impact

- The root agent has zero shell access and zero sandbox.
- Every GitHub write (applying labels, posting issue links, creating a draft PR with hardcoded `draft: true`) is parameterized in TypeScript and pinned to a validated allowlisted repository.
