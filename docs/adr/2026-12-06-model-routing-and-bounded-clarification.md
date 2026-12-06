# Model routing per station and bounded clarification with thread Q&A context

- **Date:** 2026-12-06
- **Status:** Accepted
- **Scope:** Model assignments and triage flow (`agent/lib/models.ts`, `agent/lib/factory/discussion.ts`, `agent/lib/triage/decisions.ts`, `agent/lib/factory/steps/run-triage.ts`, `agent/tools/factory.ts`, `agent/instructions.ts`)

## Context

1. On `vercel-internal-playground`, the AI Gateway provider allowlist restricts `google/gemini-decision-1` and `typesafe-ai/jev`, causing `runIssueTriage` to fail, while `openai/gpt-6-luna-decisions`, `openai/*`, `anthropic/*`, and `google/gemini-4-neon` are permitted.
2. During clarification on broad UI requests, `postClarificationQuestions` posted directly via REST while Eve's GitHub channel also posted the root agent's reply (creating duplicate comments), and `runIssueTriage` only read `issue.body` (ignoring follow-up human answers and stripping bot questions, causing infinite clarification loops).

## Decision

1. Centralize model routing in `agent/lib/models.ts`:
   - `decision`: `openai/gpt-6-luna-decisions`
   - `orchestrator`: `anthropic/claude-opus-5.5-fast`
   - `researcher`: `anthropic/claude-opus-5.5`
   - `classifier` and `analyst`: `openai/gpt-6.1-terra-fast`
   - `implementer`: `google/gemini-4-neon`
   - `reviewer`: `openai/gpt-6.1-sol-fast` (preserving cross-vendor independence from `implementer`)
   - `summary`: `google/gemini-3.8-flash` (best-effort single-paragraph progress summary for the dashboard)
2. Fold trusted human comments (`OWNER`, `MEMBER`, `COLLABORATOR`, and the issue author) plus the factory's own prior questions (stripped of `<!-- eve:github:... -->` markers) into the issue context via `buildIssueContextBody()` so numbered replies remain tied to the questions they answer while untrusted outside commenters stay excluded.
3. Remove direct REST clarification commenting from `factory.ts` so the root agent's single reply via Eve's GitHub channel is the sole comment posted on the issue.
4. Soften `actionable` and `needs_clarification` criteria to favour drafting a reasonable PR on broad/creative requests while retaining `0.5` / `0.6` thresholds, and cap clarification at 2 human reply rounds (`countClarificationReplies >= 2` proceeds to `pipeline`).

## Alternatives considered

- Removing clarification entirely: rejected because genuinely ambiguous technical requests still benefit from up to two concise clarification rounds before spinning up sandboxes.

## Consequences and security impact

- Cross-vendor review independence (`google` implementer vs `openai` reviewer) is preserved.
- Untrusted third-party issue commenters remain excluded from triage and station prompts.
