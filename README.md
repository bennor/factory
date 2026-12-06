# Factory

A security-hardened, multi-repo software factory and Passport-gated operational dashboard built on [eve](https://eve.dev), Vercel Workflows, Vercel Services, Vercel Sandbox, AI Gateway, and Vercel Connect.

## What it does

- **Takes in:** GitHub issues labelled `factory` (by a maintainer with triage permission), trusted maintainer `@mentions` on issue threads, and red CI runs on `factory/*` draft pull requests across an explicit allowlist of repositories (`FACTORY_REPOS`).
- **Produces:** Independently reviewed, signed draft pull requests containing verbatim acceptance criteria, diff-gate verification results, live UI screenshots captured offline in a headless Chromium browser, and a structured JSON compliance evidence manifest (`factory-evidence-v1`).
- **Provides live visibility:** A Vercel Passport-protected Next.js dashboard (`apps/web/`) styled per `https://vercel.com/design.md` showing work items grouped by `(repo, issue)`, live pipeline progress, per-step model assignments, direct subagent Agent Run links, GitHub checks, and Vercel Preview Deployment URLs.
- **Always stays with a human:** Marking a pull request ready for review, approving, and merging. The factory has no merge capability and hardcodes `draft: true`.

## Workflow

### High-level flow

```mermaid
flowchart LR
    Trigger["GitHub Webhook<br/>factory label · @mention · red CI"]
    Root["Root Dispatcher<br/>No sandbox · no shell"]
    WF["Deterministic Workflow<br/>factory ('use workflow')"]
    PR["Signed Draft PR<br/>Screenshots · Evidence JSON"]
    UI["Passport Dashboard<br/>Runs · Step summaries · Previews"]

    Trigger --> Root --> WF
    WF --> PR
    WF --> UI
```

### Inside the deterministic workflow (`mode: "issue"`)

```mermaid
flowchart TD
    Bind["1. bindTarget (allowlist · lock · branch pin)"]
    Triage["2. runIssueTriage (REST + thread Q&A · decide())"]
    Bind --> Triage

    Triage -->|"duplicate / answer"| Done["Cleanup and stop"]
    Triage -->|"clarify (< 2 rounds)"| Cls["classifier -> single reply on issue"] --> Done
    Triage -->|"pipeline"| Prep["3. Optional lookupRepoPackages (48h npm check) -> Optional researcher"]
    Prep --> Analyst["4. analyst (read-only · plan + sandbox-verifiable criteria)"]
    Analyst --> Impl["5a. implementer (google/gemini-4-neon · signed push)"]
    Impl --> Gate["5b. verifyPushedDiff (SHA · caps · protected paths · secrets)"]
    Gate -->|"violations & pass < 3"| Impl
    Gate -->|"pass"| Rev["5c. reviewer (openai/gpt-6.1-sol-fast · localhost Chromium)"]
    Rev -->|"request_changes & pass < 3"| Impl
    Rev -->|"approve & SHA match"| Pub["6. publishDraftPr (draft: true)"] --> Done
```

See [`docs/architecture/workflow.md`](docs/architecture/workflow.md) for the full observability topology, issue-close cancellation guards, and the `ci_fix` pipeline.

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

- Agent and contributor rules: [`AGENTS.md`](AGENTS.md)
- Engineering standards: [`docs/standards/coding-guidelines.md`](docs/standards/coding-guidelines.md)
- Architecture overview: [`docs/architecture/overview.md`](docs/architecture/overview.md)
- Deterministic workflow and diagrams: [`docs/architecture/workflow.md`](docs/architecture/workflow.md)
- Security model and egress boundaries: [`docs/architecture/security-model.md`](docs/architecture/security-model.md)
- Web dashboard and Passport auth: [`docs/architecture/dashboard.md`](docs/architecture/dashboard.md)
- Triggers, observability, and compliance evidence: [`docs/architecture/triggers-and-evidence.md`](docs/architecture/triggers-and-evidence.md)
- Coding and browser extensions: [`docs/architecture/extensions.md`](docs/architecture/extensions.md)
- Architecture Decision Records: [`docs/adr/`](docs/adr/)
