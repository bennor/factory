# Factory

A security-hardened, multi-repo software factory and Passport-gated operational dashboard built on [eve](https://eve.dev), Vercel Workflows, Vercel Services, Vercel Sandbox, AI Gateway, and Vercel Connect.

## What it does

- **Takes in:** GitHub issues labelled `factory` (by a maintainer with triage permission), trusted maintainer `@mentions` on issue threads, and red CI runs on `factory/*` draft pull requests across an explicit allowlist of repositories (`FACTORY_REPOS`).
- **Produces:** Independently reviewed, signed draft pull requests containing verbatim acceptance criteria, diff-gate verification results, live UI screenshots captured offline in a headless Chromium browser, and a structured JSON compliance evidence manifest (`factory-evidence-v1`).
- **Provides live visibility:** A Vercel Passport-protected Next.js dashboard (`apps/web/`) styled per `https://vercel.com/design.md` showing work items grouped by `(repo, issue)`, live pipeline progress, per-step model assignments, direct subagent Agent Run links, GitHub checks, and Vercel Preview Deployment URLs.
- **Always stays with a human:** Marking a pull request ready for review, approving, and merging. The factory has no merge capability and hardcodes `draft: true`.

## Workflow

```mermaid
flowchart TD
    Trigger["GitHub Webhook<br/>factory label / @mention / red CI on factory/*"]
    Root["Root Dispatcher (no sandbox, no shell)"]
    WF["Deterministic Workflow: factory ('use workflow')"]
    Trigger --> Root --> WF

    WF --> Bind["1. bindTarget (allowlist · stamped target · Blob lock · branch pin)"]
    Bind --> Triage["2. runIssueTriage (REST + thread Q&A + openai/gpt-6-luna-decisions)"]
    Triage -->|"clarify (< 2 rounds)"| Cls["classifier -> single reply on issue"]
    Triage -->|"duplicate / answer"| Stop["Report outcome and stop"]
    Triage -->|"pipeline"| OptRes["3. researcher (optional)"]
    OptRes --> Analyst["4. analyst (read-only · openai/gpt-6.1-terra-fast)"]
    Analyst --> Impl["5a. implementer (google/gemini-4-neon · signed push to pinned branch)"]
    Impl --> Gate["5b. verifyPushedDiff (SHA · caps · protected paths · secret scan)"]
    Gate -->|"violations & pass < 3"| Impl
    Gate -->|"pass"| Rev["5c. reviewer (read-only · openai/gpt-6.1-sol-fast · Chromium screenshots)"]
    Rev -->|"request_changes & pass < 3"| Impl
    Rev -->|"approve & SHA match"| Pub["6. publishDraftPr (draft: true · inline screenshots · evidence JSON)"]
    Pub --> Clean["7. finally: release lock · clear pin · retire session"]
    Cls --> Clean
    Stop --> Clean
```

## Security posture

- **No root sandbox or shell:** Root GitHub operations run as typed REST API steps with per-call narrowed Connect tokens (`tokenFallback` hardcoded to `"none"`).
- **Fail-closed multi-repo allowlist:** Webhooks and workflow calls outside `FACTORY_REPOS` are rejected before any session or sandbox starts.
- **Two-phase sandbox egress:** Package setup runs with install scripts disabled and minimal stack registries, then drops to deny-all (`{ allow: {} }`) before the station LLM runs.
- **Per-run branch pinning and signed commits:** The implementer can push only to the branch assigned to the active run, replayed through GitHub's Git Data API for signed commits.
- **Independent cross-vendor visual verification:** The `reviewer` (`openai/gpt-6.1-sol-fast`, separate vendor from `implementer` on `google/gemini-4-neon`) boots the app on localhost inside its deny-all sandbox, captures PNG screenshots via `@agent-browser/eve`, and uploads evidence from the app runtime to a dedicated public Blob store (`EVIDENCE_READ_WRITE_TOKEN`) while operational state stays private (`BLOB_READ_WRITE_TOKEN`).
- **Vercel Passport dashboard gate:** All dashboard pages (`/`, `/repositories`, `/runs/[id]`) and APIs require verified Vercel Passport authentication on deployed environments.

## Local setup

Copy `.env.example` to `.env.local` and set at least `FACTORY_REPOS` (comma-separated `owner/repo` list) and `GITHUB_CONNECTOR`, then:

```bash
pnpm install
pnpm run validate
pnpm dev           # eve local TUI
pnpm run dev:web   # dashboard against live Blob/GitHub
pnpm run dev:mock  # dashboard with mock sample data
```

## Documentation

- Engineering standards: [`docs/standards/coding-guidelines.md`](docs/standards/coding-guidelines.md)
- Architecture contracts: [`docs/architecture/`](docs/architecture/)
- Architecture Decision Records: [`docs/adr/`](docs/adr/)
