# Deterministic pre-research package lookup and scoped registry lease

- **Date:** 2026-12-06
- **Status:** Accepted
- **Scope:** Dependency audit and upgrade pipeline (`agent/lib/factory/packages.ts`, `agent/lib/factory/steps/package-lookup.ts`, `agent/lib/triage/decisions.ts`, `agent/subagents/implementer/tools/refresh-lockfile.ts`, `agent/lib/factory/steps/verify-diff.ts`, `agent/tools/factory.ts`)

## Context

Dependency-upgrade issues (such as auditing all `package.json` files and bumping packages while skipping versions published within the last 48 hours and dropping major bumps) previously hit two security boundaries:
1. `researcher` runs on the open web with no access to private repositories, so it could not see which package manager or packages a private repository used.
2. `analyst` and `implementer` run offline under `deny-all` egress, so they could neither query `registry.npmjs.org` for publish timestamps nor refresh lockfiles after editing `package.json`, and lockfile churn could trip the 2,500-line diff-gate cap.

## Decision

1. Add a closed boolean question `needs_package_lookup` to `triageWorkItem()` (`agent/lib/triage/decisions.ts`). When true, `agent/tools/factory.ts` runs a deterministic app-runtime `"use step"` (`lookupRepoPackages` in `agent/lib/factory/steps/package-lookup.ts`) **before `researcher`**.
2. `lookupRepoPackages` scans all non-vendored `package.json` manifests via narrowed `repo-read` GitHub REST calls (`listRepoTree` + `getFileContent`), detects the package manager and lockfile, queries `https://registry.npmjs.org/<pkg>` directly from the app runtime, evaluates exact semver updates against the 48-hour release-age cooldown (separating patch, minor, skipped `<48h`, and newer major versions), and injects only the sanitized public package table (no private source code) into `researcher`, `analyst`, and `implementer`.
3. Expose a single-purpose `refresh-lockfile` tool on `implementer` (`agent/subagents/implementer/tools/refresh-lockfile.ts`) that accepts only `manager: "pnpm" | "npm" | "yarn" | "bun"`, temporarily opens `REGISTRY_HOSTS` (with zero GitHub credentials and `--ignore-scripts` forced), runs `<manager> install --ignore-scripts`, and unconditionally restores `postInitPolicy()` (`deny-all`) in `finally`.
4. Separate lockfile line changes (`MAX_LOCKFILE_DIFF_LINES = 15_000`) from non-lockfile source lines (`MAX_DIFF_LINES = 2500`) in `agent/lib/factory/steps/verify-diff.ts` while continuing to scan every file for secrets and protected paths.

## Alternatives considered

- Giving `researcher` read access to private repositories: rejected because `researcher` accesses untrusted web pages and must never see proprietary source code or GitHub credentials.
- Opening general outbound registry egress for all `implementer` bash commands: rejected because arbitrary shell commands with open network egress weaken exfiltration containment; a typed, fixed-command tool with `finally` snap-back to `deny-all` keeps network exposure strictly bounded.

## Consequences and security impact

- `researcher` never sees private repository code, only the sanitized list of public package names and versions when `needs_package_lookup` is true.
- `implementer` cannot run arbitrary network commands or package lifecycle scripts during `refresh-lockfile`, and always returns to `deny-all` immediately after install finishes.
