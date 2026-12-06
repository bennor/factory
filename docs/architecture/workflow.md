# Deterministic Workflow State Machine

The entire delivery pipeline runs inside a single durable workflow tool (`agent/tools/factory.ts`, `"use workflow"`). Each step and action is implemented in its own module under `agent/lib/factory/`.

## End-to-end flow

```mermaid
flowchart TD
    Trigger["GitHub Webhook<br/>factory label / @mention / red CI on factory/*"]
    Root["Root Dispatcher (anthropic/claude-opus-5.5-fast)<br/>No sandbox · no shell · built-in default memory"]
    Trigger --> Root

    Root -->|"calls deterministic tool"| WF["factory ('use workflow')<br/>agent/tools/factory.ts"]

    subgraph Pipeline["Deterministic Workflow Pipeline (mode: issue)"]
        direction TB
        Bind["1. bindTarget ('use step')<br/>Validate FACTORY_REPOS allowlist · enforce stamped target<br/>Check open PR · acquire private Blob lock · pin branch"]
        Triage["2. runIssueTriage ('use step')<br/>GitHub REST issue + trusted comments + factory Q&A<br/>decide() on openai/gpt-6-luna-decisions · apply labels<br/>(max 2 clarification rounds)"]
        Bind --> Triage

        Triage -->|"duplicate"| Dup["Return duplicate candidates"]
        Triage -->|"answer"| Ans["Return answer summary"]
        Triage -->|"clarify (< 2 rounds)"| Cls["classifier subagent<br/>openai/gpt-6.1-terra-fast"]
        Cls --> ClsReply["Root posts single clarification comment<br/>(reply + @mention or re-apply factory to continue)"]

        Triage -->|"pipeline"| OptRes{"needs_research?"}
        OptRes -->|"yes"| Res["3. researcher subagent<br/>anthropic/claude-opus-5.5"]
        OptRes -->|"no"| Analyst
        Res --> Analyst["4. analyst subagent (read-only sandbox)<br/>openai/gpt-6.1-terra-fast<br/>Plan + pinned acceptance criteria"]

        Analyst --> LoopStart["5. Deterministic Review Loop (max 3 passes)"]
        LoopStart --> Impl["5a. implementer subagent (deny-all sandbox)<br/>google/gemini-4-neon<br/>Code · test · signed push to pinned factory/* branch"]
        Impl --> DiffGate["5b. verifyPushedDiff ('use step')<br/>Server-side SHA · file/line caps · protected paths · secret scan"]
        DiffGate -->|"violations"| LoopCheck{"pass < 3?"}
        DiffGate -->|"pass"| Rev["5c. reviewer subagent (read-only deny-all sandbox)<br/>openai/gpt-6.1-sol-fast (cross-vendor)<br/>Check diff · localhost Chromium screenshots"]
        Rev -->|"request_changes / SHA mismatch"| LoopCheck
        LoopCheck -->|"yes"| Impl
        LoopCheck -->|"no"| Exhausted["Return exhausted + findings"]
        Rev -->|"reject"| Rejected["Return rejected + findings"]
        Rev -->|"approve & reviewed_sha === headSha"| Pub["6. publishDraftPr ('use step')<br/>Idempotent draft PR (draft: true)<br/>Inline screenshots + factory-evidence-v1 JSON"]
    end

    WF --> Bind
    Pub --> Cleanup["7. finally: cleanupRun<br/>Release Blob lock · clear pin · retire unattended session"]
    Dup --> Cleanup
    Ans --> Cleanup
    ClsReply --> Cleanup
    Exhausted --> Cleanup
    Rejected --> Cleanup

    subgraph Observability["State, Evidence, and Dashboard"]
        PrivBlob["Private Blob (BLOB_READ_WRITE_TOKEN)<br/>factory-runs/ · factory-stations/ · locks · pins<br/>origin reads (useCache: false)"]
        PubBlob["Public Evidence Blob (EVIDENCE_READ_WRITE_TOKEN)<br/>Reviewer PNG screenshots for inline GitHub PRs"]
        WebUI["Passport-Gated Dashboard (apps/web/)<br/>/ Runs (grouped by issue) · /repositories · /runs/[id]<br/>Live GitHub checks · Preview URLs · Subagent Runs"]
    end

    Pipeline -.->|"sequential stage updates"| PrivBlob
    Rev -.->|"upload_evidence_screenshot (app runtime)"| PubBlob
    PrivBlob --> WebUI
    PubBlob --> WebUI
```

## Issue pipeline (`mode: "issue"`)

1. **`bindTarget`:** Validates repository against `FACTORY_REPOS`, enforces server-stamped issue number on unattended runs, checks for an existing open PR on the branch, acquires a private Blob run lock, and pins the single allowed push branch.
2. **`runIssueTriage`:** Fetches the issue, trusted human follow-up comments (`OWNER`, `MEMBER`, `COLLABORATOR`, or issue author) plus prior factory questions (`buildIssueContextBody`), labels, and duplicate candidates via GitHub REST; classifies with `decide()` (`openai/gpt-6-luna-decisions`); applies validated labels; caps clarification at 2 human reply rounds.
   - `duplicate` -> return duplicate candidates and stop.
   - `clarify` -> invoke `classifier` (`openai/gpt-6.1-terra-fast`) and return questions so the root agent posts a single clarification comment on the issue thread.
   - `answer` -> return summary and stop.
   - `pipeline` -> continue.
3. **`researcher` (optional):** Runs `anthropic/claude-opus-5.5` when `triage.needs_research` is true.
4. **`analyst`:** Read-only checkout (`openai/gpt-6.1-terra-fast`) producing an implementation plan and pinned acceptance criteria.
5. **Deterministic review loop (max 3 passes):**
   - `implementer` (`google/gemini-4-neon`): implements, runs checks, and pushes signed commits strictly to the pinned `factory/*` branch.
   - `verifyPushedDiff`: server-side diff gate verifying `headSha`, file/line caps, protected paths, and secret patterns.
   - `reviewer` (`openai/gpt-6.1-sol-fast`, different vendor, read-only): inspects the real pushed diff, boots UI routes on localhost inside its deny-all sandbox with `@agent-browser/eve` Chromium, uploads PNG screenshots via app runtime, and returns a structured verdict pinned to `reviewed_sha`.
6. **`publishDraftPr`:** Opens an idempotent signed draft pull request (`draft: true`) embedding acceptance criteria, diff summary, inline screenshots, and the `factory-evidence-v1` JSON manifest.
7. **`finally`:** Releases the Blob lock, clears the branch pin, and retires unattended sessions via `agent/hooks/retire-autonomous.ts`.

## CI-fix path (`mode: "ci_fix"`)

```text
1. verifyCiFixTarget   Confirm PR is open, draft, bot-authored, factory/* head, matching failing SHA
2. claimCiFixAttempt   Atomically increment Blob attempt counter (hard cap: 2)
3. diagnoseCiChecks    Fetch failing checks and logs via GitHub REST API, classify with decide()
   +-- non-code failure -> report cause and stop
4. Single pass         implementer -> verifyDiff -> reviewer -> report result (no new PR)
```
