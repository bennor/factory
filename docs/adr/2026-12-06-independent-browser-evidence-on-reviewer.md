# Independent browser screenshot verification on reviewer station

- **Date:** 2026-12-06
- **Status:** Accepted
- **Scope:** Visual verification and compliance evidence (`agent/subagents/reviewer/`, `agent/lib/evidence/`)

## Context

In regulated software delivery, code diffs and unit tests are often insufficient for product and risk partners who need visual proof of UI changes (screenshots and concrete walkthrough artifacts) alongside a live Preview URL before approving a change. Having the implementer self-certify its own UI weakens independence.

## Decision

Bake `@agent-browser/eve` and headless Chromium into the `reviewer` sandbox snapshot and mount the `browser` extension on `reviewer` (`agent/subagents/reviewer/extensions/browser.ts`). Because the reviewer boots the application's local dev server on `localhost` inside its sandbox, browser verification runs completely offline under `networkPolicy: "deny-all"`. Provide a narrow app-runtime tool (`upload_evidence_screenshot`) that reads PNG bytes from the reviewer sandbox and uploads them to Vercel Blob from the app runtime so Blob credentials never enter the sandbox. Embed captured screenshot URLs, captions, routes, and a structured JSON compliance evidence manifest directly into the draft pull request body.

## Alternatives considered

- Running browser verification on `implementer`: rejected because visual proof is stronger when captured independently by the cross-vendor reviewer checking the pushed branch.
- Giving the sandbox direct Blob upload credentials: rejected because no cloud credentials should ever reside inside an LLM-controlled sandbox.

## Consequences and security impact

- Every UI-affecting draft PR includes independent screenshots and a structured audit evidence summary without weakening sandbox egress isolation.
- Non-UI changes skip browser capture cleanly and record that in the evidence manifest.
