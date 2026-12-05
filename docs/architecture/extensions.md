# Extensions

## Coding extension (`eve/extensions/code`)

- Mounted on `analyst`, `implementer`, and `reviewer` only; never on the root dispatcher.
- `analyst` and `reviewer` explicitly disable `write_file` and `edit_file` via `disableTool()` so they remain strictly read-only.
- During `factoryInit()`, `AGENTS.md` (or `CLAUDE.md`) is copied from the trusted default branch to `/workspace/` so `eve/extensions/code`'s project-instructions loader picks up repository conventions. On `reviewer`, `/workspace/AGENTS.md` stays pinned to the base branch and is never refreshed from the feature branch under review.

## Browser verification extension (`@agent-browser/eve`)

- Mounted on `reviewer` (`agent/subagents/reviewer/extensions/browser.ts`) with headless Chromium baked into the reviewer sandbox snapshot via `installAgentBrowser`.
- Operates against a locally started dev server (`http://127.0.0.1:<port>`) under `networkPolicy: "deny-all"`.
- Pairs with the app-runtime `upload_evidence_screenshot` tool so screenshots are persisted to Vercel Blob without placing any Blob credentials inside the sandbox.
