import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import { runCiFixWorkflow } from "../lib/factory/ci-fix-flow.js";
import type { PackageLookupReport } from "../lib/factory/packages.js";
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
import { isIssueStillOpen } from "../lib/factory/steps/check-issue-open.js";
import { cleanupRun } from "../lib/factory/steps/cleanup.js";
import { lookupRepoPackages } from "../lib/factory/steps/package-lookup.js";
import { publishDraftPr } from "../lib/factory/steps/publish-pr.js";
import {
  recordRunUpdate,
  startRunRecord,
} from "../lib/factory/steps/record-run.js";
import { runIssueTriage } from "../lib/factory/steps/run-triage.js";
import { verifyPushedDiff } from "../lib/factory/steps/verify-diff.js";
import type {
  AnalystOutput,
  ClassifierOutput,
  FactoryWorkflowOutcome,
  ImplementerOutput,
  ResearcherOutput,
  ReviewerOutput,
} from "../lib/factory/types.js";
import { MODELS } from "../lib/models.js";
import { stationOutput } from "../lib/stations/result.js";
import {
  ANALYST_OUTPUT_SCHEMA,
  CLASSIFIER_OUTPUT_SCHEMA,
  IMPLEMENTER_OUTPUT_SCHEMA,
  RESEARCHER_OUTPUT_SCHEMA,
  REVIEWER_OUTPUT_SCHEMA,
} from "../lib/stations/schemas.js";

const MAX_IMPLEMENTER_PASSES = 3;

const reviewSummary = (review: ReviewerOutput) => ({
  blockingFindings: review.blocking_findings,
  criteriaResults: review.criteria_results,
  model: MODELS.reviewer,
  reviewedSha: review.reviewed_sha,
  summary: review.summary,
  verdict: review.verdict,
});

async function maybeLookupPackages(
  runId: string,
  repoFullName: string,
  baseBranch: string,
  needed: boolean
): Promise<PackageLookupReport | null> {
  if (!needed) {
    return null;
  }
  const report = await lookupRepoPackages(repoFullName, baseBranch);
  const eligibleUpdates = report.packages.filter(
    (p) => p.updateKind === "patch" || p.updateKind === "minor"
  ).length;
  const skippedRecent = report.packages.filter(
    (p) => p.skippedRecent !== null
  ).length;
  const majorAvailable = report.packages.filter(
    (p) => p.latestMajor !== null
  ).length;
  await recordRunUpdate(runId, {
    appendEvent: {
      at: new Date().toISOString(),
      detail: `Checked ${report.packages.length} packages across ${report.manifests.length} manifest(s) (${eligibleUpdates} eligible non-major updates, ${skippedRecent} skipped <${report.minReleaseAgeHours}h)`,
      stage: "research",
    },
    packageLookup: {
      eligibleUpdates,
      majorAvailable,
      manifests: report.manifests,
      minReleaseAgeHours: report.minReleaseAgeHours,
      packageManager: report.packageManager,
      skippedRecent,
      totalPackages: report.packages.length,
    },
    stage: "research",
  });
  return report;
}

const diffGatePatch = (
  diffGate: Awaited<ReturnType<typeof verifyPushedDiff>>,
  pass: number
) => ({
  appendEvent: {
    at: new Date().toISOString(),
    detail: diffGate.ok
      ? `Diff gate passed (${diffGate.filesChanged} files, ${diffGate.linesChanged} lines, ${diffGate.headSha.slice(0, 7)})`
      : `Diff gate failed on pass ${pass}: ${diffGate.violations.join("; ")}`,
    stage: "diff_gate" as const,
  },
  diffGate: {
    filesChanged: diffGate.filesChanged,
    headSha: diffGate.headSha,
    linesChanged: diffGate.linesChanged,
    passed: diffGate.ok,
    violations: diffGate.violations,
  },
  passes: pass,
  stage: (diffGate.ok ? "reviewer" : "diff_gate") as "reviewer" | "diff_gate",
});

const passReviewEntry = (
  review: ReviewerOutput,
  headSha: string,
  pass: number
) => ({
  ...reviewSummary(review),
  headSha,
  pass,
});

class IssueClosedAbort extends Error {
  constructor() {
    super("Issue closed during run");
    this.name = "IssueClosedAbort";
  }
}

function mapCancelledError(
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

async function ensureIssueOpen(
  runId: string,
  repoFullName: string,
  issueNumber: number
): Promise<void> {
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

const nextFindings = (review: ReviewerOutput, headSha: string) =>
  review.reviewed_sha === headSha
    ? review.blocking_findings
    : [
        `Reviewer inspected SHA '${review.reviewed_sha}' instead of '${headSha}'.`,
        ...review.blocking_findings,
      ];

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
      const runId = await startRunRecord({
        baseBranch: target.baseBranch,
        branch: target.branch,
        issueNumber: target.targetId,
        issueTitle: triageStage.issueTitle,
        mode: "issue",
        repo: target.repo.fullName,
        sessionId: target.rootSessionId,
      });

      await recordRunUpdate(runId, {
        appendEvent: {
          at: new Date().toISOString(),
          detail: `Triaged as ${triage.type} (${triage.lane}, ${triage.priority})`,
          stage: "triage",
        },
        orchestratorModel: MODELS.orchestrator,
        stage: "triage",
        triage: {
          appliedLabels: triage.labels,
          complexity: triage.complexity,
          lane: triage.lane,
          model: MODELS.decision,
          priority: triage.priority,
          type: triage.type,
        },
      });

      if (triage.lane === "duplicate") {
        await recordRunUpdate(runId, {
          completedAt: new Date().toISOString(),
          stage: "done",
          status: "completed",
        });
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
        await recordRunUpdate(runId, {
          appendEvent: {
            at: new Date().toISOString(),
            detail: `Classifier requested clarification (${cls.questions.length} questions)`,
            stage: "triage",
          },
          classifier: {
            model: MODELS.classifier,
            questions: cls.questions,
            summary: cls.summary,
          },
          completedAt: new Date().toISOString(),
          completeStation: "classifier",
          stage: "done",
          status: "needs_clarification",
        });
        return {
          outcome: "needs_clarification",
          questions: cls.questions,
          repo: target.repo.fullName,
          targetId: target.targetId,
        };
      }
      if (triage.lane === "answer") {
        await recordRunUpdate(runId, {
          completedAt: new Date().toISOString(),
          stage: "done",
          status: "completed",
        });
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
      await recordRunUpdate(runId, { branch, stage: "analyst" });

      const packageReport = await maybeLookupPackages(
        runId,
        target.repo.fullName,
        target.baseBranch,
        triage.needs_package_lookup
      );

      let research: ResearcherOutput | null = null;
      if (triage.needs_research) {
        await ensureIssueOpen(runId, target.repo.fullName, target.targetId);
        const res = await ctx
          .agent("researcher")
          .send(
            buildResearcherMessage(
              target.repo.fullName,
              target.targetId,
              triageStage,
              packageReport
            ),
            { outputSchema: RESEARCHER_OUTPUT_SCHEMA, signal: ctx.abortSignal }
          );
        research = stationOutput(
          "researcher",
          await res.result()
        ) as ResearcherOutput;
        await recordRunUpdate(runId, {
          appendEvent: {
            at: new Date().toISOString(),
            detail: `Research finished (${research.findings.length} findings)`,
            stage: "research",
          },
          completeStation: "researcher",
          research: {
            findings: research.findings.map((f) => ({
              claim: f.claim,
              confidence: f.confidence,
              notes: f.notes,
            })),
            model: MODELS.researcher,
            summary: research.summary,
          },
          stage: "analyst",
        });
      }

      await ensureIssueOpen(runId, target.repo.fullName, target.targetId);
      const analystRes = await ctx
        .agent("analyst")
        .send(
          buildAnalystMessage(
            target.repo.fullName,
            target.targetId,
            triageStage,
            research,
            packageReport
          ),
          { outputSchema: ANALYST_OUTPUT_SCHEMA, signal: ctx.abortSignal }
        );
      const analyst = stationOutput(
        "analyst",
        await analystRes.result()
      ) as AnalystOutput;
      await recordRunUpdate(runId, {
        analysis: {
          acceptanceCriteria: analyst.acceptance_criteria,
          affectedSurface: analyst.affected_surface,
          approach: analyst.approach,
          model: MODELS.analyst,
          plan: analyst.plan,
        },
        appendEvent: {
          at: new Date().toISOString(),
          detail: `Plan ready (${analyst.acceptance_criteria.length} acceptance criteria)`,
          stage: "analyst",
        },
        completeStation: "analyst",
        stage: "implementer",
      });

      let priorFindings: readonly string[] = [];
      for (let pass = 1; pass <= MAX_IMPLEMENTER_PASSES; pass += 1) {
        // biome-ignore lint/performance/noAwaitInLoops: each revision pass depends on findings from the previous pass
        await ensureIssueOpen(runId, target.repo.fullName, target.targetId);
        await recordRunUpdate(runId, {
          passes: pass,
          stage: "implementer",
        });
        const implRes = await ctx.agent("implementer").send(
          buildImplementerMessage({
            analyst,
            baseBranch: target.baseBranch,
            branch,
            issueNumber: target.targetId,
            packageReport,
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
        const implSummary = {
          changes: impl.change_summary,
          model: MODELS.implementer,
          pass,
          pushed: impl.pushed,
          verification: impl.verification,
        };
        await recordRunUpdate(runId, {
          appendEvent: {
            at: new Date().toISOString(),
            detail: `Implementer pass ${pass} finished (${impl.change_summary.length} file changes)`,
            stage: "implementer",
          },
          appendPassImplementation: implSummary,
          completeStation: "implementer",
          implementation: implSummary,
          passes: pass,
          stage: "diff_gate",
        });

        const diffGate = await verifyPushedDiff(
          target.repo.fullName,
          target.baseBranch,
          branch
        );
        await recordRunUpdate(runId, diffGatePatch(diffGate, pass));
        if (!diffGate.ok) {
          priorFindings = diffGate.violations;
          continue;
        }
        await ensureIssueOpen(runId, target.repo.fullName, target.targetId);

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
          await ensureIssueOpen(runId, target.repo.fullName, target.targetId);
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
          await recordRunUpdate(runId, {
            appendEvent: {
              at: new Date().toISOString(),
              detail: `Opened signed draft PR #${published.prNumber}`,
              stage: "publish",
            },
            appendPassReview: passReviewEntry(review, diffGate.headSha, pass),
            completedAt: new Date().toISOString(),
            completeStation: "reviewer",
            pr: {
              draft: true,
              number: published.prNumber,
              state: "open",
              title: triageStage.issueTitle,
              url: published.prUrl,
            },
            review: reviewSummary(review),
            screenshots: review.screenshots,
            stage: "done",
            status: "awaiting_review",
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
          await recordRunUpdate(runId, {
            appendEvent: {
              at: new Date().toISOString(),
              detail: `Reviewer rejected pass ${pass}: ${review.summary}`,
              stage: "reviewer",
            },
            appendPassReview: passReviewEntry(review, diffGate.headSha, pass),
            completedAt: new Date().toISOString(),
            completeStation: "reviewer",
            review: reviewSummary(review),
            screenshots: review.screenshots,
            stage: "done",
            status: "rejected",
          });
          return {
            findings: review.blocking_findings,
            outcome: "rejected",
            repo: target.repo.fullName,
            targetId: target.targetId,
          };
        }
        priorFindings = nextFindings(review, diffGate.headSha);
        await recordRunUpdate(runId, {
          appendEvent: {
            at: new Date().toISOString(),
            detail: `Reviewer requested changes on pass ${pass} (${priorFindings.length} findings): ${review.summary}`,
            stage: "reviewer",
          },
          appendPassReview: passReviewEntry(review, diffGate.headSha, pass),
          completeStation: "reviewer",
          review: reviewSummary(review),
          screenshots:
            review.screenshots.length > 0 ? review.screenshots : undefined,
          stage: "implementer",
        });
      }

      await recordRunUpdate(runId, {
        completedAt: new Date().toISOString(),
        error: priorFindings.join("; "),
        stage: "done",
        status: "exhausted",
      });
      return {
        findings: priorFindings,
        outcome: "exhausted",
        repo: target.repo.fullName,
        targetId: target.targetId,
      };
    } catch (error) {
      return mapCancelledError(error, target.repo.fullName, target.targetId);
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
