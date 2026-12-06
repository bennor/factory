import type { PackageLookupReport } from "./packages.js";
import {
  blockedPatch,
  changesRequestedPatch,
  completedPatch,
  diffGatePatch,
  exhaustedPatch,
  nextReviewFindings,
  packageLookupPatch,
  publishPatch,
  rejectPatch,
  triagePatch,
} from "./run-patches.js";
import { updatePinnedBranch } from "./steps/bind-target.js";
import { isIssueStillOpen } from "./steps/check-issue-open.js";
import { lookupRepoPackages } from "./steps/package-lookup.js";
import { publishDraftPr } from "./steps/publish-pr.js";
import { recordRunUpdate, startRunRecord } from "./steps/record-run.js";
import { runIssueTriage } from "./steps/run-triage.js";
import { verifyPushedDiff } from "./steps/verify-diff.js";
import type {
  AnalystOutput,
  BoundTarget,
  DiffGateResult,
  FactoryWorkflowOutcome,
  ImplementerOutput,
  ReviewerOutput,
  TriageStageResult,
} from "./types.js";

/**
 * Deterministic workflow stages, cancellation guards, and terminal outcome
 * helpers for `mode: "issue"`. Keeping telemetry and context plumbing here
 * lets `agent/tools/factory.ts` stay under ~90 lines of pure control flow.
 */

export interface IssueRunContext {
  readonly baseBranch: string;
  readonly issueNumber: number;
  readonly issueTitle: string;
  readonly repo: string;
  readonly rootSessionId: string;
  readonly runId: string;
  readonly triageStage: TriageStageResult;
}

export class IssueClosedAbort extends Error {
  constructor() {
    super("Issue closed during run");
    this.name = "IssueClosedAbort";
  }
}

export function mapCancelledError(
  error: unknown,
  target: BoundTarget
): FactoryWorkflowOutcome {
  if (error instanceof IssueClosedAbort) {
    return {
      outcome: "cancelled",
      reason: error.message,
      repo: target.repo.fullName,
      targetId: target.targetId,
    };
  }
  throw error;
}

/** Abort the workflow cleanly if the GitHub issue has been closed mid-run. */
export async function ensureIssueOpen(run: IssueRunContext): Promise<void> {
  "use workflow";

  const open = await isIssueStillOpen(run.repo, run.issueNumber);
  if (open) {
    return;
  }
  const now = new Date().toISOString();
  await recordRunUpdate(run.runId, {
    appendEvent: {
      at: now,
      detail: `Issue #${run.issueNumber} closed; stopping active run`,
      stage: "done",
    },
    completedAt: now,
    stage: "done",
    status: "cancelled",
  });
  throw new IssueClosedAbort();
}

/** Run triage, initialise the Blob run record, and return the immutable run context. */
export async function startIssueRun(target: BoundTarget): Promise<{
  readonly run: IssueRunContext;
  readonly triage: TriageStageResult["triage"];
}> {
  "use workflow";

  const repo = target.repo.fullName;
  const triageStage = await runIssueTriage(repo, target.targetId);
  const runId = await startRunRecord({
    baseBranch: target.baseBranch,
    branch: target.branch,
    issueNumber: target.targetId,
    issueTitle: triageStage.issueTitle,
    mode: "issue",
    repo,
    sessionId: target.rootSessionId,
  });
  await recordRunUpdate(runId, triagePatch(triageStage.triage));
  return {
    run: {
      baseBranch: target.baseBranch,
      issueNumber: target.targetId,
      issueTitle: triageStage.issueTitle,
      repo,
      rootSessionId: target.rootSessionId,
      runId,
      triageStage,
    },
    triage: triageStage.triage,
  };
}

/** Pin the run's single allowed push branch and record the transition to planning. */
export async function pinFeatureBranch(
  run: IssueRunContext,
  workType: string
): Promise<string> {
  "use workflow";

  const branch = await updatePinnedBranch(
    run.rootSessionId,
    run.repo,
    workType,
    run.issueNumber,
    run.issueTitle
  );
  await recordRunUpdate(run.runId, { branch, stage: "analyst" });
  return branch;
}

/** Run deterministic package lookup and record its summary when requested by triage. */
export async function runPackageLookup(
  run: IssueRunContext
): Promise<PackageLookupReport> {
  "use workflow";

  const report = await lookupRepoPackages(run.repo, run.baseBranch);
  await recordRunUpdate(run.runId, packageLookupPatch(report));
  return report;
}

/** Verify the pushed diff against SHA, caps, protected paths, and secret rules. */
export async function runDiffGate(
  run: IssueRunContext,
  branch: string,
  pass: number
): Promise<DiffGateResult> {
  "use workflow";

  const diff = await verifyPushedDiff(run.repo, run.baseBranch, branch);
  await recordRunUpdate(run.runId, diffGatePatch(diff, pass));
  return diff;
}

/** Publish an idempotent signed draft PR after reviewer approval and record completion. */
export async function runPublishDraftPr(
  run: IssueRunContext,
  params: {
    readonly analyst: AnalystOutput;
    readonly branch: string;
    readonly diff: DiffGateResult;
    readonly impl: ImplementerOutput;
    readonly pass: number;
    readonly review: ReviewerOutput;
  }
): Promise<FactoryWorkflowOutcome> {
  "use workflow";

  await ensureIssueOpen(run);
  const published = await publishDraftPr({
    analyst: params.analyst,
    baseBranch: run.baseBranch,
    branch: params.branch,
    diffGate: params.diff,
    implementer: params.impl,
    issueNumber: run.issueNumber,
    issueTitle: run.issueTitle,
    repoFullName: run.repo,
    reviewer: params.review,
    rootSessionId: run.rootSessionId,
  });
  await recordRunUpdate(
    run.runId,
    publishPatch({
      headSha: params.diff.headSha,
      issueTitle: run.issueTitle,
      pass: params.pass,
      published,
      review: params.review,
    })
  );
  return {
    outcome: "draft_pr_created",
    prNumber: published.prNumber,
    prUrl: published.prUrl,
    repo: run.repo,
    reviewedSha: params.review.reviewed_sha,
    screenshotsCount: params.review.screenshots.length,
    targetId: run.issueNumber,
  };
}

export async function finishDuplicate(
  run: IssueRunContext,
  duplicates: readonly number[]
): Promise<FactoryWorkflowOutcome> {
  "use workflow";

  await recordRunUpdate(run.runId, completedPatch());
  return {
    duplicates,
    outcome: "duplicate",
    repo: run.repo,
    targetId: run.issueNumber,
  };
}

export async function finishAnswer(
  run: IssueRunContext
): Promise<FactoryWorkflowOutcome> {
  "use workflow";

  await recordRunUpdate(run.runId, completedPatch());
  return {
    outcome: "answer",
    repo: run.repo,
    summary: run.issueTitle,
    targetId: run.issueNumber,
  };
}

export async function finishRejected(
  run: IssueRunContext,
  review: ReviewerOutput,
  headSha: string,
  pass: number
): Promise<FactoryWorkflowOutcome> {
  "use workflow";

  await recordRunUpdate(run.runId, rejectPatch(review, headSha, pass));
  return {
    findings: review.blocking_findings,
    outcome: "rejected",
    repo: run.repo,
    targetId: run.issueNumber,
  };
}

export async function recordChangesRequested(
  run: IssueRunContext,
  review: ReviewerOutput,
  headSha: string,
  pass: number
): Promise<readonly string[]> {
  "use workflow";

  const findings = nextReviewFindings(review, headSha);
  await recordRunUpdate(
    run.runId,
    changesRequestedPatch(review, headSha, pass, findings)
  );
  return findings;
}

export async function finishExhausted(
  run: IssueRunContext,
  findings: readonly string[]
): Promise<FactoryWorkflowOutcome> {
  "use workflow";

  await recordRunUpdate(run.runId, exhaustedPatch(findings));
  return {
    findings,
    outcome: "exhausted",
    repo: run.repo,
    targetId: run.issueNumber,
  };
}

export function implementerBlockerReason(
  impl: ImplementerOutput
): string | null {
  if (impl.status === "blocked") {
    return (
      impl.blocker_reason ??
      (impl.known_limitations.join("; ") ||
        "Implementer reported an unrecoverable blocker.")
    );
  }
  if (!impl.pushed && impl.change_summary.length === 0) {
    return (
      impl.blocker_reason ??
      (impl.known_limitations.join("; ") ||
        "Implementer could not push changes.")
    );
  }
  return null;
}

export async function finishBlocked(
  run: IssueRunContext,
  stage: "analyst" | "implementer",
  reason: string
): Promise<FactoryWorkflowOutcome> {
  "use workflow";

  await recordRunUpdate(run.runId, blockedPatch(stage, reason));
  return {
    outcome: "blocked",
    reason,
    repo: run.repo,
    stage,
    targetId: run.issueNumber,
  };
}
