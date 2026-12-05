# Multi-repo allowlist with runtime shallow cloning

- **Date:** 2026-12-06
- **Status:** Accepted
- **Scope:** Repository targeting (`agent/lib/repos.ts`, `agent/lib/github/`)

## Context

The upstream Foreman template pins a single `FACTORY_REPO` at build time. Engineering organisations operate multiple repositories under shared governance and need one hardened factory deployment to serve an explicit, audited list of repositories without deploying a separate app per repository.

## Decision

Support an explicit comma-separated `FACTORY_REPOS` allowlist (with `FACTORY_REPO` accepted as a single-repo fallback for compatibility). Fail closed on any webhook or workflow invocation whose target repository is not on the allowlist. Station sandboxes use a shared prewarmed tool snapshot (`pnpm`, `gh`, signed-push `git` shim, and headless Chromium on `reviewer`) and perform a per-run shallow clone of the validated target repository inside `factoryInit(repo)`. Every Blob key, token scope, branch pin, and GitHub REST request is scoped strictly to the validated `owner/repo`.

## Alternatives considered

- Allowing any repository where the GitHub App is installed: rejected because an accidental org-wide app installation would silently expand the factory's blast radius.
- Deploying one Vercel project per repository: rejected because operational overhead and policy drift scale linearly with repository count.

## Consequences and security impact

- Webhooks from non-allowlisted repositories are rejected before any session or sandbox starts.
- Each run pays a short shallow clone in `factoryInit` instead of build-time repository prewarming, trading a few seconds of cold init for clean multi-repo isolation.
