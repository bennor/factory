# Single deterministic factory workflow replacing LLM station orchestration

- **Date:** 2026-12-06
- **Status:** Accepted
- **Scope:** Root orchestrator (`agent/tools/factory.ts`, `agent/lib/factory/`)

## Context

In the default Foreman template, the root LLM decides which stations to invoke, in what order, when to retry, and what arguments to pass to `gh`. In regulated engineering environments, allowing a root LLM to improvise pipeline order, skip review, or alter acceptance criteria creates unacceptable variance and audit risk.

## Decision

Replace multi-tool root LLM orchestration with a single deterministic `"use workflow"` tool at `agent/tools/factory.ts`. The root agent acts strictly as a thin dispatcher calling `factory`. Workflow code pins analyst acceptance criteria in workflow state, enforces a maximum of 3 implementer passes, runs a server-side diff gate before review, and requires `reviewer.verdict === "approve"` with `reviewer.reviewed_sha === verified.headSha` before creating a draft pull request. Each step and action lives in its own focused file under `agent/lib/factory/`.

## Alternatives considered

- Keeping prompt-driven station orchestration with eval checks: rejected because prompt rules can be bypassed by prompt injection or model drift and are harder to audit than executable TypeScript control flow.
- Using an external CI orchestrator outside Eve: rejected because Eve durable workflows provide built-in retries, trace spans, and pause/resume semantics without separate infrastructure.

## Consequences and security impact

- Pipeline ordering, loop caps, and review-to-SHA binding are enforced in runtime code rather than prose instructions.
- `agent/tools/factory.ts` stays within 80-140 lines so reviewers and auditors can inspect the entire delivery state machine in minutes.
