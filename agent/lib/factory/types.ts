import type { RepoSpec } from "../repos.js";
import type { TriageResult } from "../triage/run.js";

/** Mode selector for the deterministic `factory` workflow tool. */
export type FactoryMode = "issue" | "ci_fix";

export interface EvidenceScreenshot {
  readonly caption: string;
  readonly route: string;
  readonly url: string;
}

export interface AnalystOutput {
  readonly acceptance_criteria: readonly string[];
  readonly affected_surface: readonly string[];
  readonly approach: string;
  readonly artifact_id: string | null;
  readonly assumptions: readonly string[];
  readonly blocker_reason: string | null;
  readonly open_questions: readonly string[];
  readonly plan: readonly string[];
  readonly problem_statement: string;
  readonly risks: readonly string[];
  readonly status: "ok" | "blocked";
  readonly test_strategy: string;
}

export interface ImplementerOutput {
  readonly base: string;
  readonly blocker_reason: string | null;
  readonly branch: string;
  readonly change_summary: ReadonlyArray<{
    readonly change: string;
    readonly path: string;
  }>;
  readonly deviations: readonly string[];
  readonly known_limitations: readonly string[];
  readonly pushed: boolean;
  readonly status: "ok" | "blocked";
  readonly verification: ReadonlyArray<{
    readonly command: string;
    readonly result: string;
  }>;
}

export interface ReviewerOutput {
  readonly blocking_findings: readonly string[];
  readonly criteria_results: ReadonlyArray<{
    readonly criterion: string;
    readonly evidence: string;
    readonly pass: boolean;
  }>;
  readonly reviewed_sha: string;
  readonly screenshots: readonly EvidenceScreenshot[];
  readonly suggestions: readonly string[];
  readonly summary: string;
  readonly verdict: "approve" | "request_changes" | "reject";
}

export interface ClassifierOutput {
  readonly actionable: boolean;
  readonly affected_area: string;
  readonly complexity: "trivial" | "small" | "medium" | "large";
  readonly needs_clarification: boolean;
  readonly priority: "critical" | "high" | "medium" | "low";
  readonly questions: readonly string[];
  readonly summary: string;
  readonly type:
    | "bug"
    | "feature"
    | "refactor"
    | "question"
    | "chore"
    | "security";
}

export interface ResearcherOutput {
  readonly artifact_id: string | null;
  readonly findings: ReadonlyArray<{
    readonly claim: string;
    readonly confidence: "high" | "medium" | "low";
    readonly notes: string;
    readonly sources: ReadonlyArray<{
      readonly title: string;
      readonly url: string;
    }>;
  }>;
  readonly gaps: readonly string[];
  readonly summary: string;
}

export interface BoundTarget {
  readonly baseBranch: string;
  readonly branch: string;
  readonly existingPrUrl: string | null;
  readonly lockAcquired: boolean;
  readonly mode: FactoryMode;
  readonly repo: RepoSpec;
  readonly rootSessionId: string;
  readonly targetId: number;
}

export interface DiffGateResult {
  readonly filesChanged: number;
  readonly headSha: string;
  readonly linesChanged: number;
  readonly ok: boolean;
  readonly violations: readonly string[];
}

export interface ComplianceEvidenceManifest {
  readonly branch: string;
  readonly diffGate: {
    readonly filesChanged: number;
    readonly linesChanged: number;
    readonly passed: boolean;
  };
  readonly issueNumber: number;
  readonly models: {
    readonly implementer: string;
    readonly reviewer: string;
  };
  readonly repo: string;
  readonly reviewedSha: string;
  readonly schema: "factory-evidence-v1";
  readonly screenshots: readonly EvidenceScreenshot[];
  readonly sessionId: string;
  readonly timestamp: string;
  readonly verdict: ReviewerOutput["verdict"];
}

export type FactoryWorkflowOutcome =
  | {
      readonly outcome: "already_in_progress";
      readonly repo: string;
      readonly targetId: number;
    }
  | {
      readonly outcome: "blocked";
      readonly reason: string;
      readonly repo: string;
      readonly stage: "analyst" | "implementer";
      readonly targetId: number;
    }
  | {
      readonly outcome: "cancelled";
      readonly reason: string;
      readonly repo: string;
      readonly targetId: number;
    }
  | {
      readonly existingPrUrl: string;
      readonly outcome: "existing_draft_pr";
      readonly repo: string;
      readonly targetId: number;
    }
  | {
      readonly duplicates: readonly number[];
      readonly outcome: "duplicate";
      readonly repo: string;
      readonly targetId: number;
    }
  | {
      readonly outcome: "needs_clarification";
      readonly questions: readonly string[];
      readonly repo: string;
      readonly targetId: number;
    }
  | {
      readonly outcome: "answer";
      readonly repo: string;
      readonly summary: string;
      readonly targetId: number;
    }
  | {
      readonly outcome: "draft_pr_created";
      readonly prNumber: number;
      readonly prUrl: string;
      readonly repo: string;
      readonly reviewedSha: string;
      readonly screenshotsCount: number;
      readonly targetId: number;
    }
  | {
      readonly findings: readonly string[];
      readonly outcome: "rejected" | "exhausted";
      readonly repo: string;
      readonly targetId: number;
    }
  | {
      readonly outcome: "ci_fixed";
      readonly repo: string;
      readonly reviewedSha: string;
      readonly targetId: number;
    }
  | {
      readonly outcome:
        | "ci_non_code_failure"
        | "ci_attempts_exhausted"
        | "ci_skipped";
      readonly reason: string;
      readonly repo: string;
      readonly targetId: number;
    };

export interface TriageStageResult {
  readonly issueBody: string;
  readonly issueTitle: string;
  readonly triage: TriageResult;
}
