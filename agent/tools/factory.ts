import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import { runCiFixWorkflow } from "../lib/factory/ci-fix-flow.js";
import {
  handleTriageLane,
  runAnalyst,
  runImplementer,
  runResearcher,
  runReviewer,
} from "../lib/factory/station-calls.js";
import { bindTarget } from "../lib/factory/steps/bind-target.js";
import { cleanupRun } from "../lib/factory/steps/cleanup.js";
import type { FactoryWorkflowOutcome } from "../lib/factory/types.js";
import {
  finishBlocked,
  finishExhausted,
  finishRejected,
  implementerBlockerReason,
  mapCancelledError,
  pinFeatureBranch,
  recordChangesRequested,
  runDiffGate,
  runPackageLookup,
  runPublishDraftPr,
  startIssueRun,
} from "../lib/factory/workflow-guards.js";

const MAX_IMPLEMENTER_PASSES = 3;

const isApprovedAtHead = (
  review: { readonly reviewed_sha: string; readonly verdict: string },
  headSha: string
): boolean => review.verdict === "approve" && review.reviewed_sha === headSha;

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

      const { run, triage } = await startIssueRun(target);
      const earlyOutcome = await handleTriageLane(ctx, run, triage);
      if (earlyOutcome) {
        return earlyOutcome;
      }

      const branch = await pinFeatureBranch(run, triage.type);
      const packages = triage.needs_package_lookup
        ? await runPackageLookup(run)
        : null;
      const research = triage.needs_research
        ? await runResearcher(ctx, run, packages)
        : null;
      const analyst = await runAnalyst(ctx, run, research, packages);
      if (analyst.status === "blocked") {
        return await finishBlocked(
          run,
          "analyst",
          analyst.blocker_reason ?? "Analyst reported an unrecoverable blocker."
        );
      }

      let priorFindings: readonly string[] = [];
      for (let pass = 1; pass <= MAX_IMPLEMENTER_PASSES; pass += 1) {
        // biome-ignore lint/performance/noAwaitInLoops: each revision pass depends on findings from the previous pass
        const impl = await runImplementer(ctx, run, {
          analyst,
          branch,
          packages,
          pass,
          priorFindings,
        });
        const implBlocker = implementerBlockerReason(impl);
        if (implBlocker) {
          return await finishBlocked(run, "implementer", implBlocker);
        }
        const diff = await runDiffGate(run, branch, pass);
        if (!diff.ok) {
          priorFindings = diff.violations;
          continue;
        }

        const review = await runReviewer(ctx, run, {
          analyst,
          branch,
          diff,
          impl,
        });
        if (isApprovedAtHead(review, diff.headSha)) {
          return await runPublishDraftPr(run, {
            analyst,
            branch,
            diff,
            impl,
            pass,
            review,
          });
        }
        if (review.verdict === "reject") {
          return await finishRejected(run, review, diff.headSha, pass);
        }

        priorFindings = await recordChangesRequested(
          run,
          review,
          diff.headSha,
          pass
        );
      }

      return await finishExhausted(run, priorFindings);
    } catch (error) {
      return mapCancelledError(error, target);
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
