import type { PackageLookupReport } from "./packages.js";
import { packageLookupPatch } from "./run-patches.js";
import { isIssueStillOpen } from "./steps/check-issue-open.js";
import { lookupRepoPackages } from "./steps/package-lookup.js";
import { recordRunUpdate } from "./steps/record-run.js";
import type { FactoryWorkflowOutcome } from "./types.js";

/**
 * Workflow lifecycle guards and deterministic pre-station helpers kept out of
 * `agent/tools/factory.ts` so the main workflow stays scannable at a glance.
 */

export class IssueClosedAbort extends Error {
  constructor() {
    super("Issue closed during run");
    this.name = "IssueClosedAbort";
  }
}

export function mapCancelledError(
  error: unknown,
  repo: string,
  targetId: number
): FactoryWorkflowOutcome {
  if (error instanceof IssueClosedAbort) {
    return {
      outcome: "cancelled",
      reason: error.message,
      repo,
      targetId,
    };
  }
  throw error;
}

/** Abort the workflow cleanly if the GitHub issue has been closed mid-run. */
export async function ensureIssueOpen(
  runId: string,
  repoFullName: string,
  issueNumber: number
): Promise<void> {
  "use workflow";

  const open = await isIssueStillOpen(repoFullName, issueNumber);
  if (open) {
    return;
  }
  const now = new Date().toISOString();
  await recordRunUpdate(runId, {
    appendEvent: {
      at: now,
      detail: `Issue #${issueNumber} closed; stopping active run`,
      stage: "done",
    },
    completedAt: now,
    stage: "done",
    status: "cancelled",
  });
  throw new IssueClosedAbort();
}

/** Run deterministic package lookup and record its summary when requested by triage. */
export async function runPackageLookup(
  runId: string,
  repoFullName: string,
  baseBranch: string
): Promise<PackageLookupReport> {
  "use workflow";

  const report = await lookupRepoPackages(repoFullName, baseBranch);
  await recordRunUpdate(runId, packageLookupPatch(report));
  return report;
}
