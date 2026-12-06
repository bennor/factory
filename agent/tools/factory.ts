import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import { runCiFixWorkflow } from "../lib/factory/ci-fix-flow.js";
import {
  buildAnalystMessage,
  buildClassifierMessage,
  buildImplementerMessage,
  buildResearcherMessage,
  buildReviewerMessage,
} from "../lib/factory/prompts/handoff.js";
import {
  bindTarget,
  updatePinnedBranch,
} from "../lib/factory/steps/bind-target.js";
import { cleanupRun } from "../lib/factory/steps/cleanup.js";
import { publishDraftPr } from "../lib/factory/steps/publish-pr.js";
import {
  postClarificationQuestions,
  runIssueTriage,
} from "../lib/factory/steps/run-triage.js";
import { verifyPushedDiff } from "../lib/factory/steps/verify-diff.js";
import type {
  AnalystOutput,
  ClassifierOutput,
  FactoryWorkflowOutcome,
  ImplementerOutput,
  ResearcherOutput,
  ReviewerOutput,
} from "../lib/factory/types.js";
import { stationOutput } from "../lib/stations/result.js";
import {
  ANALYST_OUTPUT_SCHEMA,
  CLASSIFIER_OUTPUT_SCHEMA,
  IMPLEMENTER_OUTPUT_SCHEMA,
  RESEARCHER_OUTPUT_SCHEMA,
  REVIEWER_OUTPUT_SCHEMA,
} from "../lib/stations/schemas.js";

const MAX_IMPLEMENTER_PASSES = 3;

export default defineWorkflowTool({
  description:
    "Run the deterministic software factory pipeline for an allowlisted GitHub repository issue or factory PR CI failure.",
  async execute(input, ctx): Promise<FactoryWorkflowOutcome> {
    "use workflow";

    const target = await bindTarget({
      auth: ctx.session.auth.current,
      mode: input.mode,
      requestedRepo: input.repo,
      requestedTargetId:
        input.mode === "ci_fix" ? input.pullRequestNumber : input.issueNumber,
      rootSessionId: ctx.session.id,
    });

    if (!target.lockAcquired) {
      return {
        outcome: "already_in_progress",
        repo: target.repo.fullName,
        targetId: target.targetId,
      };
    }

    try {
      if (target.mode === "ci_fix") {
        return await runCiFixWorkflow(target, ctx);
      }
      if (target.existingPrUrl) {
        return {
          existingPrUrl: target.existingPrUrl,
          outcome: "existing_draft_pr",
          repo: target.repo.fullName,
          targetId: target.targetId,
        };
      }

      const triageStage = await runIssueTriage(
        target.repo.fullName,
        target.targetId
      );
      const { triage } = triageStage;

      if (triage.lane === "duplicate") {
        return {
          duplicates: triage.duplicates,
          outcome: "duplicate",
          repo: target.repo.fullName,
          targetId: target.targetId,
        };
      }
      if (triage.lane === "clarify") {
        const clsRes = await ctx
          .agent("classifier")
          .send(
            buildClassifierMessage(
              target.repo.fullName,
              target.targetId,
              triageStage
            ),
            { outputSchema: CLASSIFIER_OUTPUT_SCHEMA, signal: ctx.abortSignal }
          );
        const cls = stationOutput(
          "classifier",
          await clsRes.result()
        ) as ClassifierOutput;
        await postClarificationQuestions(
          target.repo.fullName,
          target.targetId,
          cls.questions
        );
        return {
          outcome: "needs_clarification",
          questions: cls.questions,
          repo: target.repo.fullName,
          targetId: target.targetId,
        };
      }
      if (triage.lane === "answer") {
        return {
          outcome: "answer",
          repo: target.repo.fullName,
          summary: triageStage.issueTitle,
          targetId: target.targetId,
        };
      }

      const branch = await updatePinnedBranch(
        target.rootSessionId,
        target.repo.fullName,
        triage.type,
        target.targetId,
        triageStage.issueTitle
      );

      let research: ResearcherOutput | null = null;
      if (triage.needs_research) {
        const res = await ctx
          .agent("researcher")
          .send(
            buildResearcherMessage(
              target.repo.fullName,
              target.targetId,
              triageStage
            ),
            { outputSchema: RESEARCHER_OUTPUT_SCHEMA, signal: ctx.abortSignal }
          );
        research = stationOutput(
          "researcher",
          await res.result()
        ) as ResearcherOutput;
      }

      const analystRes = await ctx
        .agent("analyst")
        .send(
          buildAnalystMessage(
            target.repo.fullName,
            target.targetId,
            triageStage,
            research
          ),
          { outputSchema: ANALYST_OUTPUT_SCHEMA, signal: ctx.abortSignal }
        );
      const analyst = stationOutput(
        "analyst",
        await analystRes.result()
      ) as AnalystOutput;

      let priorFindings: readonly string[] = [];
      for (let pass = 1; pass <= MAX_IMPLEMENTER_PASSES; pass += 1) {
        // biome-ignore lint/performance/noAwaitInLoops: each revision pass depends on findings from the previous pass
        const implRes = await ctx.agent("implementer").send(
          buildImplementerMessage({
            analyst,
            baseBranch: target.baseBranch,
            branch,
            issueNumber: target.targetId,
            pass,
            priorFindings,
            repo: target.repo.fullName,
            triageStage,
          }),
          { outputSchema: IMPLEMENTER_OUTPUT_SCHEMA, signal: ctx.abortSignal }
        );
        const impl = stationOutput(
          "implementer",
          await implRes.result()
        ) as ImplementerOutput;

        const diffGate = await verifyPushedDiff(
          target.repo.fullName,
          target.baseBranch,
          branch
        );
        if (!diffGate.ok) {
          priorFindings = diffGate.violations;
          continue;
        }

        const revRes = await ctx.agent("reviewer").send(
          buildReviewerMessage({
            analyst,
            baseBranch: target.baseBranch,
            branch,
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
          review.verdict === "approve" &&
          review.reviewed_sha === diffGate.headSha
        ) {
          const published = await publishDraftPr({
            analyst,
            baseBranch: target.baseBranch,
            branch,
            diffGate,
            implementer: impl,
            issueNumber: target.targetId,
            issueTitle: triageStage.issueTitle,
            repoFullName: target.repo.fullName,
            reviewer: review,
            rootSessionId: target.rootSessionId,
          });
          return {
            outcome: "draft_pr_created",
            prNumber: published.prNumber,
            prUrl: published.prUrl,
            repo: target.repo.fullName,
            reviewedSha: review.reviewed_sha,
            screenshotsCount: review.screenshots.length,
            targetId: target.targetId,
          };
        }
        if (review.verdict === "reject") {
          return {
            findings: review.blocking_findings,
            outcome: "rejected",
            repo: target.repo.fullName,
            targetId: target.targetId,
          };
        }
        priorFindings =
          review.reviewed_sha === diffGate.headSha
            ? review.blocking_findings
            : [
                `Reviewer inspected SHA '${review.reviewed_sha}' instead of '${diffGate.headSha}'.`,
                ...review.blocking_findings,
              ];
      }

      return {
        findings: priorFindings,
        outcome: "exhausted",
        repo: target.repo.fullName,
        targetId: target.targetId,
      };
    } finally {
      await cleanupRun(target);
    }
  },
  inputSchema: z.object({
    issueNumber: z.number().int().positive().optional(),
    mode: z.enum(["issue", "ci_fix"]),
    pullRequestNumber: z.number().int().positive().optional(),
    repo: z.string().min(3).optional(),
  }),
});
