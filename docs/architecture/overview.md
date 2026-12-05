# Architecture Overview

This factory turns labelled GitHub issues across an explicit allowlist of repositories into independently reviewed, visually verified, signed draft pull requests.

## Trust zones

```text
GitHub Webhooks (signed, allowlisted repos only)
   |
   v
Root Dispatcher (app runtime, NO sandbox, NO shell)
   |  Calls single deterministic workflow tool: `factory`
   v
Durable Workflow (`agent/tools/factory.ts`, "use workflow")
   |-- Typed GitHub REST steps (`repo-read` / `repo-triage` per-call Connect tokens)
   |-- Private Vercel Blob state (run locks, CI counters, branch pins, session artifacts)
   |-- Server-side diff gate (head SHA, protected paths, diff caps, secret scan)
   |
   +-- Isolated Station Sandboxes (per-run shallow clone -> deny-all egress)
        |-- analyst     (read-only, code ext, repo checkout)
        |-- implementer (coding model A, code ext, pinned single-branch signed push)
        +-- reviewer    (coding model B, read-only, code ext, @agent-browser/eve Chromium)
```

## Core invariants

- **Human merge boundary:** The factory stops at a signed draft pull request (`draft: true` hardcoded). Marking ready and merging always remain human actions.
- **No root shell:** All root GitHub operations run as typed REST API calls inside `"use step"` functions.
- **Fail-closed targeting:** Any repository outside `FACTORY_REPOS` is rejected at webhook dispatch and inside workflow steps.
- **Cross-vendor independence:** `implementer` and `reviewer` use different model vendors, fresh child sessions, and independent sandboxes. The reviewer inspects the pushed branch and verifies running UI locally before approving.
