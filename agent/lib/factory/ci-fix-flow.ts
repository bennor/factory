import type { AgentSession, AgentSessionOptions } from "eve/tools";
import { stationOutput } from "../stations/result.js";
import {
  IMPLEMENTER_OUTPUT_SCHEMA,
  REVIEWER_OUTPUT_SCHEMA,
} from "../stations/schemas.js";
import {
  buildCiFixImplementerMessage,
  buildReviewerMessage,
} from "./prompts/handoff.js";
import { prepareCiFix } from "./steps/ci-fix-state.js";
import { verifyPushedDiff } from "./steps/verify-diff.js";
import type {
  BoundTarget,
  FactoryWorkflowOutcome,
  ImplementerOutput,
  ReviewerOutput,
} from "./types.js";

interface CiFixWorkflowContext {
  readonly abortSignal: AbortSignal;
  readonly agent: (name: string, options?: AgentSessionOptions) => AgentSession;
}

/** Execute the single-pass bounded CI-fix workflow path. */
export async function runCiFixWorkflow(
  target: BoundTarget,
  ctx: CiFixWorkflowContext
): Promise<FactoryWorkflowOutcome> {
  "use workflow";

  const ci = await prepareCiFix(target.repo.fullName, target.targetId);
  if (ci.action === "skip") {
    return {
      outcome: "ci_skipped",
      reason: ci.reason,
      repo: target.repo.fullName,
      targetId: target.targetId,
    };
  }
  if (ci.action === "exhausted") {
    return {
      outcome: "ci_attempts_exhausted",
      reason: ci.reason,
      repo: target.repo.fullName,
      targetId: target.targetId,
    };
  }
  if (ci.action === "non_code") {
    return {
      outcome: "ci_non_code_failure",
      reason: ci.reason,
      repo: target.repo.fullName,
      targetId: target.targetId,
    };
  }

  const implRes = await ctx.agent("implementer").send(
    buildCiFixImplementerMessage({
      baseBranch: ci.baseBranch,
      branch: ci.branch,
      diagnosisSummary: ci.diagnosisSummary,
      failingChecks: ci.failingChecks,
      logExcerpt: ci.logExcerpt,
      pullNumber: target.targetId,
      repo: target.repo.fullName,
    }),
    { outputSchema: IMPLEMENTER_OUTPUT_SCHEMA, signal: ctx.abortSignal }
  );
  const impl = stationOutput(
    "implementer",
    await implRes.result()
  ) as ImplementerOutput;

  const diffGate = await verifyPushedDiff(
    target.repo.fullName,
    ci.baseBranch,
    ci.branch
  );
  if (!diffGate.ok) {
    return {
      findings: diffGate.violations,
      outcome: "rejected",
      repo: target.repo.fullName,
      targetId: target.targetId,
    };
  }

  const revRes = await ctx.agent("reviewer").send(
    buildReviewerMessage({
      analyst: {
        acceptance_criteria: [
          `Fix failing checks: ${ci.failingChecks.join(", ")}`,
        ],
        affected_surface: [],
        approach: ci.diagnosisSummary,
        artifact_id: null,
        assumptions: [],
        blocker_reason: null,
        open_questions: [],
        plan: [ci.diagnosisSummary],
        problem_statement: ci.diagnosisSummary,
        risks: [],
        status: "ok",
        test_strategy: "Confirm failing CI checks pass locally.",
      },
      baseBranch: ci.baseBranch,
      branch: ci.branch,
      diffGate,
      implementer: impl,
      issueNumber: target.targetId,
      repo: target.repo.fullName,
    }),
    { outputSchema: REVIEWER_OUTPUT_SCHEMA, signal: ctx.abortSignal }
  );
  const review = stationOutput(
    "reviewer",
    await revRes.result()
  ) as ReviewerOutput;

  if (
    review.verdict !== "approve" ||
    review.reviewed_sha !== diffGate.headSha
  ) {
    return {
      findings:
        review.blocking_findings.length > 0
          ? review.blocking_findings
          : ["Reviewer did not approve matching commit SHA."],
      outcome: "rejected",
      repo: target.repo.fullName,
      targetId: target.targetId,
    };
  }

  return {
    outcome: "ci_fixed",
    repo: target.repo.fullName,
    reviewedSha: review.reviewed_sha,
    targetId: target.targetId,
  };
}
