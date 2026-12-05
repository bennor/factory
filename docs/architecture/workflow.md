# Deterministic Workflow State Machine

The entire delivery pipeline runs inside a single durable workflow tool (`agent/tools/factory.ts`, `"use workflow"`). Each step and action is implemented in its own module under `agent/lib/factory/`.

## Issue pipeline (`mode: "issue"`)

```text
1. bindTarget       Validate allowlisted repo, enforce server-stamped issue ID, check idempotency, acquire Blob lock
2. runTriage        Fetch issue/labels/duplicates via GitHub REST API, run decide(), apply repo labels
   |-- duplicate -> return duplicate candidates -> stop
   |-- clarify   -> run classifier -> post questions on stamped issue -> stop
   |-- answer    -> return answer guidance -> stop
   +-- pipeline  -> continue
3. researcher       Optional web research (only when triage.needs_research is true)
4. analyst          Read-only repo checkout -> produce plan + acceptance criteria (pinned in workflow state)
5. Review loop      Deterministic `for` loop (max 3 implementer passes / 2 revision cycles):
   a. implementer   Code, test, and push signed commits to the single pinned `factory/*` branch
   b. verifyDiff    Server-side diff gate: verify head SHA, file/line caps, protected paths, secret patterns
   c. reviewer      Independent cross-vendor review on pushed branch + localhost browser screenshots
      |-- approve (matching reviewed_sha === verified.headSha) -> break
      |-- request_changes -> pass findings back to implementer if passes remain
      +-- reject -> stop without opening a PR
6. publishDraftPr   Idempotent draft PR (`draft: true`) with acceptance criteria, diff summary, screenshots, and JSON evidence manifest
7. finally          Release Blob lock, clear branch pin; `turn.settled` hook retires unattended session
```

## CI-fix path (`mode: "ci_fix"`)

```text
1. verifyCiFixTarget   Confirm PR is open, draft, bot-authored, factory/* head, matching failing SHA
2. claimCiFixAttempt   Atomically increment Blob attempt counter (hard cap: 2)
3. diagnoseCiChecks    Fetch failing checks and logs via GitHub REST API, classify with decide()
   +-- non-code failure -> report cause and stop
4. Single pass         implementer -> verifyDiff -> reviewer -> report result (no new PR)
```
