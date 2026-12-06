import type { AgentSession, AgentSessionOptions } from "eve/tools";
import { stationOutput } from "../stations/result.js";
import {
  ANALYST_OUTPUT_SCHEMA,
  CLASSIFIER_OUTPUT_SCHEMA,
  IMPLEMENTER_OUTPUT_SCHEMA,
  RESEARCHER_OUTPUT_SCHEMA,
  REVIEWER_OUTPUT_SCHEMA,
} from "../stations/schemas.js";
import type { PackageLookupReport } from "./packages.js";
import {
  buildAnalystMessage,
  buildClassifierMessage,
  buildImplementerMessage,
  buildResearcherMessage,
  buildReviewerMessage,
} from "./prompts/handoff.js";
import {
  analystPatch,
  classifierPatch,
  implementerPatch,
  researchPatch,
} from "./run-patches.js";
import { recordRunUpdate } from "./steps/record-run.js";
import type {
  AnalystOutput,
  ClassifierOutput,
  DiffGateResult,
  FactoryWorkflowOutcome,
  ImplementerOutput,
  ResearcherOutput,
  ReviewerOutput,
} from "./types.js";
import {
  ensureIssueOpen,
  finishAnswer,
  finishDuplicate,
  type IssueRunContext,
} from "./workflow-guards.js";

/**
 * Typed `"use workflow"` station runners combining `ensureIssueOpen`,
 * `ctx.agent(...).send(...)`, schema extraction, and `recordRunUpdate` so
 * `agent/tools/factory.ts` reads purely as top-level pipeline control flow.
 */

export interface FactoryWorkflowContext {
  readonly abortSignal: AbortSignal;
  readonly agent: (name: string, options?: AgentSessionOptions) => AgentSession;
}

/** Handle non-pipeline triage lanes (`duplicate`, `answer`, `clarify`), or return null to continue. */
export async function handleTriageLane(
  ctx: FactoryWorkflowContext,
  run: IssueRunContext,
  triage: IssueRunContext["triageStage"]["triage"]
): Promise<FactoryWorkflowOutcome | null> {
  "use workflow";

  if (triage.lane === "duplicate") {
    return await finishDuplicate(run, triage.duplicates);
  }
  if (triage.lane === "answer") {
    return await finishAnswer(run);
  }
  if (triage.lane === "clarify") {
    return await runClarify(ctx, run);
  }
  return null;
}

export async function runClarify(
  ctx: FactoryWorkflowContext,
  run: IssueRunContext
): Promise<FactoryWorkflowOutcome> {
  "use workflow";

  const res = await ctx
    .agent("classifier")
    .send(buildClassifierMessage(run.repo, run.issueNumber, run.triageStage), {
      outputSchema: CLASSIFIER_OUTPUT_SCHEMA,
      signal: ctx.abortSignal,
    });
  const cls = stationOutput(
    "classifier",
    await res.result()
  ) as ClassifierOutput;
  await recordRunUpdate(run.runId, classifierPatch(cls));
  return {
    outcome: "needs_clarification",
    questions: cls.questions,
    repo: run.repo,
    targetId: run.issueNumber,
  };
}

export async function runResearcher(
  ctx: FactoryWorkflowContext,
  run: IssueRunContext,
  packages: PackageLookupReport | null
): Promise<ResearcherOutput> {
  "use workflow";

  await ensureIssueOpen(run);
  const res = await ctx
    .agent("researcher")
    .send(
      buildResearcherMessage(
        run.repo,
        run.issueNumber,
        run.triageStage,
        packages
      ),
      { outputSchema: RESEARCHER_OUTPUT_SCHEMA, signal: ctx.abortSignal }
    );
  const research = stationOutput(
    "researcher",
    await res.result()
  ) as ResearcherOutput;
  await recordRunUpdate(run.runId, researchPatch(research));
  return research;
}

export async function runAnalyst(
  ctx: FactoryWorkflowContext,
  run: IssueRunContext,
  research: ResearcherOutput | null,
  packages: PackageLookupReport | null
): Promise<AnalystOutput> {
  "use workflow";

  await ensureIssueOpen(run);
  const res = await ctx
    .agent("analyst")
    .send(
      buildAnalystMessage(
        run.repo,
        run.issueNumber,
        run.triageStage,
        research,
        packages
      ),
      { outputSchema: ANALYST_OUTPUT_SCHEMA, signal: ctx.abortSignal }
    );
  const analyst = stationOutput("analyst", await res.result()) as AnalystOutput;
  await recordRunUpdate(run.runId, analystPatch(analyst));
  return analyst;
}

export async function runImplementer(
  ctx: FactoryWorkflowContext,
  run: IssueRunContext,
  params: {
    readonly analyst: AnalystOutput;
    readonly branch: string;
    readonly packages: PackageLookupReport | null;
    readonly pass: number;
    readonly priorFindings: readonly string[];
  }
): Promise<ImplementerOutput> {
  "use workflow";

  await ensureIssueOpen(run);
  await recordRunUpdate(run.runId, {
    passes: params.pass,
    stage: "implementer",
  });
  const res = await ctx.agent("implementer").send(
    buildImplementerMessage({
      analyst: params.analyst,
      baseBranch: run.baseBranch,
      branch: params.branch,
      issueNumber: run.issueNumber,
      packageReport: params.packages,
      pass: params.pass,
      priorFindings: params.priorFindings,
      repo: run.repo,
      triageStage: run.triageStage,
    }),
    { outputSchema: IMPLEMENTER_OUTPUT_SCHEMA, signal: ctx.abortSignal }
  );
  const impl = stationOutput(
    "implementer",
    await res.result()
  ) as ImplementerOutput;
  await recordRunUpdate(run.runId, implementerPatch(impl, params.pass));
  return impl;
}

export async function runReviewer(
  ctx: FactoryWorkflowContext,
  run: IssueRunContext,
  params: {
    readonly analyst: AnalystOutput;
    readonly branch: string;
    readonly diff: DiffGateResult;
    readonly impl: ImplementerOutput;
  }
): Promise<ReviewerOutput> {
  "use workflow";

  await ensureIssueOpen(run);
  const res = await ctx.agent("reviewer").send(
    buildReviewerMessage({
      analyst: params.analyst,
      baseBranch: run.baseBranch,
      branch: params.branch,
      diffGate: params.diff,
      implementer: params.impl,
      issueNumber: run.issueNumber,
      repo: run.repo,
    }),
    { outputSchema: REVIEWER_OUTPUT_SCHEMA, signal: ctx.abortSignal }
  );
  return stationOutput("reviewer", await res.result()) as ReviewerOutput;
}
