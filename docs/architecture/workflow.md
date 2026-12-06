# Deterministic Workflow State Machine

The entire delivery pipeline runs inside a single durable workflow tool (`agent/tools/factory.ts`, `"use workflow"`). Each step and action is implemented in its own module under `agent/lib/factory/`.

## 1. System and observability topology

```mermaid
flowchart LR
    GH["GitHub Webhooks<br/>factory label · @mention · red CI · issues.closed"]
    Root["Root Dispatcher<br/>anthropic/claude-opus-5.5-fast<br/>No sandbox · no shell"]
    WF["Deterministic Workflow<br/>factory ('use workflow')"]
    PrivBlob["Private Blob<br/>factory-runs/ · factory-stations/<br/>locks · branch pins (useCache: false)"]
    PubBlob["Public Evidence Blob<br/>Reviewer PNG screenshots"]
    WebUI["Passport-Gated Dashboard<br/>/ · /repositories · /runs/[id]<br/>Step summaries · Lightbox · Delete"]

    GH -->|"issues.closed -> cancel open runs"| PrivBlob
    GH -->|"allowlisted repo"| Root
    Root -->|"single tool call"| WF
    WF -->|"stage updates + Flash 3.8 summaries"| PrivBlob
    WF -->|"app-runtime screenshot upload"| PubBlob
    PrivBlob --> WebUI
    PubBlob --> WebUI
    WebUI -.->|"DELETE /api/runs/[id]"| PrivBlob
```

## 2. Issue delivery pipeline (`mode: "issue"`)

`isIssueStillOpen` (`"use step"`) runs before `researcher`, `analyst`, each `implementer` pass, `reviewer`, and `publishDraftPr`. If the GitHub issue closes mid-run, the workflow marks the run `cancelled` and exits cleanly through `finally`.

```mermaid
flowchart TD
    Bind["1. bindTarget ('use step')<br/>Allowlist · stamped target · open-PR check · Blob lock · branch pin"]
    Triage["2. runIssueTriage ('use step')<br/>REST issue + trusted comments + factory Q&A<br/>decide() on openai/gpt-6-luna-decisions"]
    Bind --> Triage

    Triage -->|"duplicate / answer"| EarlyExit["Return outcome"]
    Triage -->|"clarify (< 2 human reply rounds)"| Cls["classifier (openai/gpt-6.1-terra-fast)<br/>Root posts single clarification comment"]
    Triage -->|"pipeline"| OptPkg{"needs_package_lookup?"}
    OptPkg -->|"yes"| PkgStep["2b. lookupRepoPackages ('use step')<br/>Scan all package.json · query npm registry (48h cooldown)<br/>Sanitized package table only"]
    OptPkg -->|"no"| OptRes{"needs_research?"}
    PkgStep --> OptRes

    OptRes -->|"yes"| Res["3. researcher<br/>anthropic/claude-opus-5.5"]
    OptRes -->|"no"| Analyst
    Res --> Analyst["4. analyst (read-only sandbox)<br/>openai/gpt-6.1-terra-fast<br/>Plan + sandbox-verifiable criteria"]

    Analyst --> Impl["5a. implementer (deny-all sandbox)<br/>google/gemini-4-neon<br/>Code · CLI checks · signed push"]
    Impl --> Gate["5b. verifyPushedDiff ('use step')<br/>SHA · file/line caps · protected paths · secrets"]
    Gate -->|"violations"| Retry{"pass < 3?"}
    Gate -->|"pass"| Rev["5c. reviewer (read-only deny-all sandbox)<br/>openai/gpt-6.1-sol-fast (cross-vendor)<br/>Diff · checks · localhost Chromium screenshots"]

    Rev -->|"request_changes / SHA mismatch"| Retry
    Retry -->|"yes"| Impl
    Retry -->|"no"| Exhausted["Return exhausted + findings"]
    Rev -->|"reject"| Rejected["Return rejected + findings"]
    Rev -->|"approve & SHA match"| Pub["6. publishDraftPr ('use step')<br/>draft: true · inline screenshots · factory-evidence-v1"]

    EarlyExit --> Cleanup["7. finally: cleanupRun<br/>Release Blob lock · clear pin · retire unattended session"]
    Cls --> Cleanup
    Exhausted --> Cleanup
    Rejected --> Cleanup
    Pub --> Cleanup
```

## 3. CI-fix pipeline (`mode: "ci_fix"`)

```mermaid
flowchart LR
    Verify["1. verifyCiFixTarget<br/>Open draft bot PR on factory/*<br/>matching failing SHA"]
    Claim["2. claimCiFixAttempt<br/>Atomic Blob counter<br/>(max 2 attempts)"]
    Diag["3. diagnoseCiChecks<br/>REST checks + logs<br/>decide() code vs infra"]
    StopInfra["Report non-code failure"]
    Pass["4. Single pass<br/>implementer -> verifyPushedDiff -> reviewer"]
    Done["Report result<br/>(no new PR)"]

    Verify --> Claim --> Diag
    Diag -->|"non-code failure"| StopInfra
    Diag -->|"code failure"| Pass --> Done
```

## Stage notes

1. **`bindTarget`:** Validates repository against `FACTORY_REPOS`, enforces server-stamped issue number on unattended runs, checks for an existing open PR on the branch, acquires a private Blob run lock, and pins the single allowed push branch.
2. **`runIssueTriage`:** Fetches the issue, trusted human follow-up comments (`OWNER`, `MEMBER`, `COLLABORATOR`, or issue author) plus prior factory questions (`buildIssueContextBody`), labels, and duplicate candidates via GitHub REST; classifies with `decide()` (`openai/gpt-6-luna-decisions`); applies validated labels; caps clarification at 2 human reply rounds.
3. **`researcher` (optional):** Runs `anthropic/claude-opus-5.5` when `triage.needs_research` is true.
4. **`analyst`:** Read-only checkout (`openai/gpt-6.1-terra-fast`) producing an implementation plan and acceptance criteria verifiable inside an offline headless Linux sandbox.
5. **Deterministic review loop (max 3 passes):** `implementer` (`google/gemini-4-neon`, offline CLI only) -> `verifyPushedDiff` -> `reviewer` (`openai/gpt-6.1-sol-fast`, cross-vendor, read-only + localhost Chromium screenshots).
6. **`publishDraftPr`:** Opens an idempotent signed draft pull request (`draft: true`) embedding acceptance criteria, diff summary, inline screenshots, and the `factory-evidence-v1` JSON manifest.
7. **Issue-close cancellation (`isIssueStillOpen`):** Checked before `researcher`, `analyst`, each `implementer` pass, `reviewer`, and `publishDraftPr`. If the issue closes mid-run, the workflow writes `status: "cancelled"` and exits cleanly through `finally`.
8. **`finally`:** Releases the Blob lock, clears the branch pin, and retires unattended sessions via `agent/hooks/retire-autonomous.ts`.
