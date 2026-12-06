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
import type {
  AnalystOutput,
  ClassifierOutput,
  DiffGateResult,
  ImplementerOutput,
  ResearcherOutput,
  ReviewerOutput,
  TriageStageResult,
} from "./types.js";

/**
 * Typed `"use workflow"` wrappers around `ctx.agent(...).send(...)` and schema
 * extraction so `agent/tools/factory.ts` reads purely as pipeline control flow.
 */

export interface FactoryWorkflowContext {
  readonly abortSignal: AbortSignal;
  readonly agent: (name: string, options?: AgentSessionOptions) => AgentSession;
}

export async function callClassifier(
  ctx: FactoryWorkflowContext,
  repo: string,
  issueNumber: number,
  triageStage: TriageStageResult
): Promise<ClassifierOutput> {
  "use workflow";

  const res = await ctx
    .agent("classifier")
    .send(buildClassifierMessage(repo, issueNumber, triageStage), {
      outputSchema: CLASSIFIER_OUTPUT_SCHEMA,
      signal: ctx.abortSignal,
    });
  return stationOutput("classifier", await res.result()) as ClassifierOutput;
}

export async function callResearcher(
  ctx: FactoryWorkflowContext,
  repo: string,
  issueNumber: number,
  triageStage: TriageStageResult,
  packageReport: PackageLookupReport | null
): Promise<ResearcherOutput> {
  "use workflow";

  const res = await ctx
    .agent("researcher")
    .send(
      buildResearcherMessage(repo, issueNumber, triageStage, packageReport),
      { outputSchema: RESEARCHER_OUTPUT_SCHEMA, signal: ctx.abortSignal }
    );
  return stationOutput("researcher", await res.result()) as ResearcherOutput;
}

export async function callAnalyst(
  ctx: FactoryWorkflowContext,
  repo: string,
  issueNumber: number,
  triageStage: TriageStageResult,
  research: ResearcherOutput | null,
  packageReport: PackageLookupReport | null
): Promise<AnalystOutput> {
  "use workflow";

  const res = await ctx
    .agent("analyst")
    .send(
      buildAnalystMessage(
        repo,
        issueNumber,
        triageStage,
        research,
        packageReport
      ),
      { outputSchema: ANALYST_OUTPUT_SCHEMA, signal: ctx.abortSignal }
    );
  return stationOutput("analyst", await res.result()) as AnalystOutput;
}

export async function callImplementer(
  ctx: FactoryWorkflowContext,
  params: {
    readonly analyst: AnalystOutput;
    readonly baseBranch: string;
    readonly branch: string;
    readonly issueNumber: number;
    readonly packageReport: PackageLookupReport | null;
    readonly pass: number;
    readonly priorFindings: readonly string[];
    readonly repo: string;
    readonly triageStage: TriageStageResult;
  }
): Promise<ImplementerOutput> {
  "use workflow";

  const res = await ctx
    .agent("implementer")
    .send(buildImplementerMessage(params), {
      outputSchema: IMPLEMENTER_OUTPUT_SCHEMA,
      signal: ctx.abortSignal,
    });
  return stationOutput("implementer", await res.result()) as ImplementerOutput;
}

export async function callReviewer(
  ctx: FactoryWorkflowContext,
  params: {
    readonly analyst: AnalystOutput;
    readonly baseBranch: string;
    readonly branch: string;
    readonly diffGate: DiffGateResult;
    readonly implementer: ImplementerOutput;
    readonly issueNumber: number;
    readonly repo: string;
  }
): Promise<ReviewerOutput> {
  "use workflow";

  const res = await ctx.agent("reviewer").send(buildReviewerMessage(params), {
    outputSchema: REVIEWER_OUTPUT_SCHEMA,
    signal: ctx.abortSignal,
  });
  return stationOutput("reviewer", await res.result()) as ReviewerOutput;
}
