# Two-phase sandbox egress, signed commits, and per-run branch pinning

- **Date:** 2026-12-06
- **Status:** Accepted
- **Scope:** Station sandboxes and push gates (`agent/lib/github/egress.ts`, `agent/lib/github/repo-sandbox.ts`, `agent/lib/factory/branch.ts`)

## Context

Station sandboxes execute repository code, package installations, and test commands driven by an LLM. Leaving registry or GitHub egress open during LLM execution allows prompt-injected code to exfiltrate repository contents or abuse broad branch push permissions.

## Decision

Enforce two-phase sandbox egress: during `factoryInit()`, allow GitHub only for the single-command `repo-read` clone lease and minimal stack package registries for `FACTORY_SETUP_COMMAND` (with install scripts disabled by default). Immediately after `factoryInit()` finishes, drop the sandbox network policy to deny-all (`{ allow: {} }`) before handing control to the station LLM. Open GitHub hosts only for runtime-controlled `git fetch` or `git push` leases and restore deny-all in `finally`. Enable signed commits through GitHub's Git Data API by default, pin each run's implementer push to the exact branch assigned for that run, and add a boot-time production guard refusing unsafe overrides (`FACTORY_SANDBOX_EGRESS=open`, `FACTORY_ALLOW_INSTALL_SCRIPTS=1`, `FACTORY_ALLOW_WORKFLOW_CHANGES=1`).

## Alternatives considered

- Leaving GitHub and npm registries open for the entire station turn: rejected because any code running in the sandbox could exfiltrate data via outbound HTTP to allowed registries or public GitHub endpoints.

## Consequences and security impact

- Station LLMs operate completely offline during coding, testing, and localhost browser verification.
- A compromised implementer cannot overwrite another run's `factory/*` branch or weaken egress via production environment flags.
