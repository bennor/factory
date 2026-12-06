# Use a dedicated public Blob store for inline PR screenshot evidence

- **Date:** 2026-12-06
- **Status:** Accepted
- **Scope:** Visual verification evidence (`agent/lib/evidence/screenshot.ts`, `apps/web/components/run-detail-view.tsx`)

## Context

All factory state (run records, run locks, branch pins, CI attempt counters, handoff artifacts, and memory) lives in a private Vercel Blob store (`BLOB_READ_WRITE_TOKEN`). When reviewer screenshots were uploaded to that private store, GitHub's Camo image proxy received HTTP `403` and could not render embedded `![caption](url)` screenshots inline in draft pull request descriptions.

## Decision

Provision a dedicated public Vercel Blob store (`EVIDENCE_READ_WRITE_TOKEN`) used exclusively by `uploadScreenshotEvidence()` for PNG UI screenshots captured by the independent `reviewer` station. Keep `BLOB_READ_WRITE_TOKEN` strictly private for all operational state, run records, locks, pins, and artifacts. When `EVIDENCE_READ_WRITE_TOKEN` is unset (or `FACTORY_EVIDENCE_BLOB_ACCESS=private` is set), fall back to private storage and proxy images through the Passport-protected `/api/evidence` route.

## Alternatives considered

- Making the primary state Blob store public: rejected because run records, artifacts, and locks must remain private.
- Committing screenshot PNGs onto the feature branch: rejected because `reviewer` is strictly read-only and visual proof should not pollute repository git history or code diffs.

## Consequences and security impact

- Draft PR descriptions render live visual verification screenshots inline on GitHub while sensitive operational state remains in the private Blob store.
- No Blob credentials enter any sandbox; uploads occur strictly from the app runtime after PNG magic-byte and path validation.
