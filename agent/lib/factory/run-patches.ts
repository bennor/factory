import { MODELS } from "../models.js";
import type { Triage } from "../triage/decisions.js";
import type { PackageLookupReport } from "./packages.js";
import type { RunRecordPatch } from "./run-record.js";
import type {
  AnalystOutput,
  ClassifierOutput,
  DiffGateResult,
  ImplementerOutput,
  ResearcherOutput,
  ReviewerOutput,
} from "./types.js";

/**
 * Pure telemetry patch builders converting structured station and step outputs
 * into `RunRecordPatch` objects for `recordRunUpdate`.
 */

const nowIso = (): string => new Date().toISOString();

function reviewSummary(review: ReviewerOutput) {
  return {
    blockingFindings: review.blocking_findings,
    criteriaResults: review.criteria_results,
    model: MODELS.reviewer,
    reviewedSha: review.reviewed_sha,
    summary: review.summary,
    verdict: review.verdict,
  };
}

function passReviewEntry(
  review: ReviewerOutput,
  headSha: string,
  pass: number
) {
  return { ...reviewSummary(review), headSha, pass };
}

export function nextReviewFindings(
  review: ReviewerOutput,
  headSha: string
): readonly string[] {
  return review.reviewed_sha === headSha
    ? review.blocking_findings
    : [
        `Reviewer inspected SHA '${review.reviewed_sha}' instead of '${headSha}'.`,
        ...review.blocking_findings,
      ];
}

export function triagePatch(triage: Triage): RunRecordPatch {
  return {
    appendEvent: {
      at: nowIso(),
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
  };
}

export function completedPatch(): RunRecordPatch {
  return {
    completedAt: nowIso(),
    stage: "done",
    status: "completed",
  };
}

export function classifierPatch(cls: ClassifierOutput): RunRecordPatch {
  const now = nowIso();
  return {
    appendEvent: {
      at: now,
      detail: `Classifier requested clarification (${cls.questions.length} questions)`,
      stage: "triage",
    },
    classifier: {
      model: MODELS.classifier,
      questions: cls.questions,
      summary: cls.summary,
    },
    completedAt: now,
    completeStation: "classifier",
    stage: "done",
    status: "needs_clarification",
  };
}

export function packageLookupPatch(
  report: PackageLookupReport
): RunRecordPatch {
  const eligibleUpdates = report.packages.filter(
    (p) => p.updateKind === "patch" || p.updateKind === "minor"
  ).length;
  const skippedRecent = report.packages.filter(
    (p) => p.skippedRecent !== null
  ).length;
  const majorAvailable = report.packages.filter(
    (p) => p.latestMajor !== null
  ).length;
  return {
    appendEvent: {
      at: nowIso(),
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
  };
}

export function researchPatch(research: ResearcherOutput): RunRecordPatch {
  return {
    appendEvent: {
      at: nowIso(),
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
  };
}

export function analystPatch(analyst: AnalystOutput): RunRecordPatch {
  return {
    analysis: {
      acceptanceCriteria: analyst.acceptance_criteria,
      affectedSurface: analyst.affected_surface,
      approach: analyst.approach,
      model: MODELS.analyst,
      plan: analyst.plan,
    },
    appendEvent: {
      at: nowIso(),
      detail: `Plan ready (${analyst.acceptance_criteria.length} acceptance criteria)`,
      stage: "analyst",
    },
    completeStation: "analyst",
    stage: "implementer",
  };
}

export function implementerPatch(
  impl: ImplementerOutput,
  pass: number
): RunRecordPatch {
  const summary = {
    changes: impl.change_summary,
    model: MODELS.implementer,
    pass,
    pushed: impl.pushed,
    verification: impl.verification,
  };
  return {
    appendEvent: {
      at: nowIso(),
      detail: `Implementer pass ${pass} finished (${impl.change_summary.length} file changes)`,
      stage: "implementer",
    },
    appendPassImplementation: summary,
    completeStation: "implementer",
    implementation: summary,
    passes: pass,
    stage: "diff_gate",
  };
}

export function diffGatePatch(
  diffGate: DiffGateResult,
  pass: number
): RunRecordPatch {
  return {
    appendEvent: {
      at: nowIso(),
      detail: diffGate.ok
        ? `Diff gate passed (${diffGate.filesChanged} files, ${diffGate.linesChanged} lines, ${diffGate.headSha.slice(0, 7)})`
        : `Diff gate failed on pass ${pass}: ${diffGate.violations.join("; ")}`,
      stage: "diff_gate",
    },
    diffGate: {
      filesChanged: diffGate.filesChanged,
      headSha: diffGate.headSha,
      linesChanged: diffGate.linesChanged,
      passed: diffGate.ok,
      violations: diffGate.violations,
    },
    passes: pass,
    stage: diffGate.ok ? "reviewer" : "diff_gate",
  };
}

export function publishPatch(params: {
  readonly headSha: string;
  readonly issueTitle: string;
  readonly pass: number;
  readonly published: { readonly prNumber: number; readonly prUrl: string };
  readonly review: ReviewerOutput;
}): RunRecordPatch {
  const now = nowIso();
  return {
    appendEvent: {
      at: now,
      detail: `Opened signed draft PR #${params.published.prNumber}`,
      stage: "publish",
    },
    appendPassReview: passReviewEntry(
      params.review,
      params.headSha,
      params.pass
    ),
    completedAt: now,
    completeStation: "reviewer",
    pr: {
      draft: true,
      number: params.published.prNumber,
      state: "open",
      title: params.issueTitle,
      url: params.published.prUrl,
    },
    review: reviewSummary(params.review),
    screenshots: params.review.screenshots,
    stage: "done",
    status: "awaiting_review",
  };
}

export function rejectPatch(
  review: ReviewerOutput,
  headSha: string,
  pass: number
): RunRecordPatch {
  const now = nowIso();
  return {
    appendEvent: {
      at: now,
      detail: `Reviewer rejected pass ${pass}: ${review.summary}`,
      stage: "reviewer",
    },
    appendPassReview: passReviewEntry(review, headSha, pass),
    completedAt: now,
    completeStation: "reviewer",
    review: reviewSummary(review),
    screenshots: review.screenshots,
    stage: "done",
    status: "rejected",
  };
}

export function changesRequestedPatch(
  review: ReviewerOutput,
  headSha: string,
  pass: number,
  findings: readonly string[]
): RunRecordPatch {
  return {
    appendEvent: {
      at: nowIso(),
      detail: `Reviewer requested changes on pass ${pass} (${findings.length} findings): ${review.summary}`,
      stage: "reviewer",
    },
    appendPassReview: passReviewEntry(review, headSha, pass),
    completeStation: "reviewer",
    review: reviewSummary(review),
    screenshots: review.screenshots.length > 0 ? review.screenshots : undefined,
    stage: "implementer",
  };
}

export function exhaustedPatch(findings: readonly string[]): RunRecordPatch {
  return {
    completedAt: nowIso(),
    error: findings.join("; "),
    stage: "done",
    status: "exhausted",
  };
}

export function blockedPatch(
  stage: "analyst" | "implementer",
  reason: string
): RunRecordPatch {
  const now = nowIso();
  return {
    appendEvent: {
      at: now,
      detail: `Blocked at ${stage}: ${reason}`,
      stage,
    },
    completedAt: now,
    error: reason,
    stage: "done",
    status: "failed",
  };
}
