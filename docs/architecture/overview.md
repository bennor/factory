# Architecture Overview

This factory turns labelled GitHub issues across an explicit allowlist of repositories into independently reviewed, visually verified, signed draft pull requests, paired with a Vercel Passport-protected operational dashboard.

## Service topology and trust zones

Both the Eve agent (`agent/`) and the operational Next.js 16 dashboard (`apps/web/`) deploy together as one Vercel Services project (`vercel.ts` via `withEve`).

```text
GitHub Webhooks (/eve/v1/github)             Operators (Vercel Passport)
   |                                            |
   v                                            v
Root Dispatcher (app runtime, no shell)      Dashboard (apps/web/)
   |  Invokes deterministic `factory` tool      |-- /              Runs grouped by (repo, issue)
   v                                            |-- /repositories  Allowlisted repos & activity
Durable Workflow ("use workflow")               +-- /runs/[id]     Live progress, subagent runs,
   |-- Typed GitHub REST steps                                     checks, previews, screenshots
   |-- Private Blob (runs, stations, locks, pins, memory)
   |-- Public Evidence Blob (reviewer PR screenshots)
   +-- Isolated Station Sandboxes (per-run shallow clone -> deny-all egress)
        |-- analyst     (openai/gpt-6.1-terra-fast, read-only)
        |-- implementer (google/gemini-4-neon, pinned single-branch signed push)
        +-- reviewer    (openai/gpt-6.1-sol-fast, read-only, @agent-browser/eve Chromium)
```

## Core invariants

- **Human merge boundary:** The factory stops at a signed draft pull request (`draft: true` hardcoded). Marking ready and merging always remain human actions.
- **No root shell:** All root GitHub operations run as typed REST API calls inside `"use step"` functions.
- **Fail-closed targeting:** Any repository outside `FACTORY_REPOS` is rejected at webhook dispatch and inside workflow steps.
- **Cross-vendor independence:** `implementer` (`google/gemini-4-neon`) and `reviewer` (`openai/gpt-6.1-sol-fast`) use different model vendors, fresh child sessions, and independent sandboxes.
- **Protected observability:** Dashboard pages and API routes require verified Vercel Passport authentication on deployed environments and read strongly consistent origin Blob state (`useCache: false`).
- **Standard memory:** Root memory uses Eve's built-in `fileMemory()` scoped `byPrincipal` (`agent/memory.ts`); subagents mount no memory slots.
