import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import { runCiFixWorkflow } from "../lib/factory/ci-fix-flow.js";
import {
  analystPatch,
  changesRequestedPatch,
  classifierPatch,
  completedPatch,
  diffGatePatch,
  exhaustedPatch,
  implementerPatch,
  nextReviewFindings,
  publishPatch,
  rejectPatch,
  researchPatch,
  triagePatch,
} from "../lib/factory/run-patches.js";
import {
  callAnalyst,
  callClassifier,
  callImplementer,
  callResearcher,
  callReviewer,
} from "../lib/factory/station-calls.js";
import {
  bindTarget,
  updatePinnedBranch,
} from "../lib/factory/steps/bind-target.js";
import { cleanupRun } from "../lib/factory/steps/cleanup.js";
import { publishDraftPr } from "../lib/factory/steps/publish-pr.js";
import {
  recordRunUpdate,
  startRunRecord,
} from "../lib/factory/steps/record-run.js";
import { runIssueTriage } from "../lib/factory/steps/run-triage.js";
import { verifyPushedDiff } from "../lib/factory/steps/verify-diff.js";
import type {
  FactoryWorkflowOutcome,
  ResearcherOutput,
} from "../lib/factory/types.js";
import {
  ensureIssueOpen,
  mapCancelledError,
  runPackageLookup,
} from "../lib/factory/workflow-guards.js";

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
    const repo = target.repo.fullName;
    const { baseBranch, rootSessionId, targetId } = target;

    if (!target.lockAcquired) {
      return { outcome: "already_in_progress", repo, targetId };
    }

    try {
      if (target.mode === "ci_fix") {
        return await runCiFixWorkflow(target, ctx);
      }
      if (target.existingPrUrl) {
        return {
          existingPrUrl: target.existingPrUrl,
          outcome: "existing_draft_pr",
          repo,
          targetId,
        };
      }

      const triageStage = await runIssueTriage(repo, targetId);
      const { issueTitle, triage } = triageStage;
      const runId = await startRunRecord({
        baseBranch,
        branch: target.branch,
        issueNumber: targetId,
        issueTitle,
        mode: "issue",
        repo,
        sessionId: rootSessionId,
      });
      await recordRunUpdate(runId, triagePatch(triage));

      if (triage.lane === "duplicate") {
        await recordRunUpdate(runId, completedPatch());
        return {
          duplicates: triage.duplicates,
          outcome: "duplicate",
          repo,
          targetId,
        };
      }
      if (triage.lane === "answer") {
        await recordRunUpdate(runId, completedPatch());
        return { outcome: "answer", repo, summary: issueTitle, targetId };
      }
      if (triage.lane === "clarify") {
        const cls = await callClassifier(ctx, repo, targetId, triageStage);
        await recordRunUpdate(runId, classifierPatch(cls));
        return {
          outcome: "needs_clarification",
          questions: cls.questions,
          repo,
          targetId,
        };
      }

      const branch = await updatePinnedBranch(
        rootSessionId,
        repo,
        triage.type,
        targetId,
        issueTitle
      );
      await recordRunUpdate(runId, { branch, stage: "analyst" });

      const packageReport = triage.needs_package_lookup
        ? await runPackageLookup(runId, repo, baseBranch)
        : null;

      let research: ResearcherOutput | null = null;
      if (triage.needs_research) {
        await ensureIssueOpen(runId, repo, targetId);
        research = await callResearcher(
          ctx,
          repo,
          targetId,
          triageStage,
          packageReport
        );
        await recordRunUpdate(runId, researchPatch(research));
      }

      await ensureIssueOpen(runId, repo, targetId);
      const analyst = await callAnalyst(
        ctx,
        repo,
        targetId,
        triageStage,
        research,
        packageReport
      );
      await recordRunUpdate(runId, analystPatch(analyst));

      let priorFindings: readonly string[] = [];
      for (let pass = 1; pass <= MAX_IMPLEMENTER_PASSES; pass += 1) {
        // biome-ignore lint/performance/noAwaitInLoops: each revision pass depends on findings from the previous pass
        await ensureIssueOpen(runId, repo, targetId);
        await recordRunUpdate(runId, { passes: pass, stage: "implementer" });

        const impl = await callImplementer(ctx, {
          analyst,
          baseBranch,
          branch,
          issueNumber: targetId,
          packageReport,
          pass,
          priorFindings,
          repo,
          triageStage,
        });
        await recordRunUpdate(runId, implementerPatch(impl, pass));

        const diffGate = await verifyPushedDiff(repo, baseBranch, branch);
        await recordRunUpdate(runId, diffGatePatch(diffGate, pass));
        if (!diffGate.ok) {
          priorFindings = diffGate.violations;
          continue;
        }

        await ensureIssueOpen(runId, repo, targetId);
        const review = await callReviewer(ctx, {
          analyst,
          baseBranch,
          branch,
          diffGate,
          implementer: impl,
          issueNumber: targetId,
          repo,
        });

        if (
          review.verdict === "approve" &&
          review.reviewed_sha === diffGate.headSha
        ) {
          await ensureIssueOpen(runId, repo, targetId);
          const published = await publishDraftPr({
            analyst,
            baseBranch,
            branch,
            diffGate,
            implementer: impl,
            issueNumber: targetId,
            issueTitle,
            repoFullName: repo,
            reviewer: review,
            rootSessionId,
          });
          await recordRunUpdate(
            runId,
            publishPatch({
              headSha: diffGate.headSha,
              issueTitle,
              pass,
              published,
              review,
            })
          );
          return {
            outcome: "draft_pr_created",
            prNumber: published.prNumber,
            prUrl: published.prUrl,
            repo,
            reviewedSha: review.reviewed_sha,
            screenshotsCount: review.screenshots.length,
            targetId,
          };
        }

        if (review.verdict === "reject") {
          await recordRunUpdate(
            runId,
            rejectPatch(review, diffGate.headSha, pass)
          );
          return {
            findings: review.blocking_findings,
            outcome: "rejected",
            repo,
            targetId,
          };
        }

        priorFindings = nextReviewFindings(review, diffGate.headSha);
        await recordRunUpdate(
          runId,
          changesRequestedPatch(review, diffGate.headSha, pass, priorFindings)
        );
      }

      await recordRunUpdate(runId, exhaustedPatch(priorFindings));
      return { findings: priorFindings, outcome: "exhausted", repo, targetId };
    } catch (error) {
      return mapCancelledError(error, repo, targetId);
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
