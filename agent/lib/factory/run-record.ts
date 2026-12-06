/**
 * Pure, import-free run record types and merge helpers shared between the
 * factory workflow (`agent/`) and the read-only web dashboard (`apps/web/`).
 */

export const RUN_RECORD_VERSION = 1;

export type RunStatus =
  | "running"
  | "awaiting_review"
  | "needs_clarification"
  | "completed"
  | "rejected"
  | "exhausted"
  | "failed";

export type RunStage =
  | "bind"
  | "triage"
  | "research"
  | "analyst"
  | "implementer"
  | "diff_gate"
  | "reviewer"
  | "publish"
  | "done";

export type PreviewState =
  | "ready"
  | "pending"
  | "failed"
  | "skipped"
  | "inactive";

export interface RunPreview {
  readonly inspectorUrl: string | null;
  readonly name: string;
  readonly state: PreviewState;
  readonly url: string | null;
}

export type CheckOutcome = "passed" | "failed" | "pending";

export interface RunCheck {
  readonly name: string;
  readonly note: string | null;
  readonly outcome: CheckOutcome;
  readonly running: boolean;
  readonly url: string | null;
}

export interface RunChecks {
  readonly failed: number;
  readonly items: readonly RunCheck[];
  readonly passed: number;
  readonly pending: number;
  readonly state: "passing" | "failing" | "pending" | "none";
  readonly total: number;
}

export interface RunTriageInfo {
  readonly appliedLabels: readonly string[];
  readonly complexity: string;
  readonly lane: string;
  readonly priority: string;
  readonly type: string;
}

export interface RunDiffGateInfo {
  readonly filesChanged: number;
  readonly headSha: string;
  readonly linesChanged: number;
  readonly passed: boolean;
  readonly violations: readonly string[];
}

export interface RunPullRequest {
  readonly draft: boolean;
  readonly number: number;
  readonly state: "open" | "merged" | "closed";
  readonly title: string;
  readonly url: string;
}

export interface RunCriterionResult {
  readonly criterion: string;
  readonly evidence: string;
  readonly pass: boolean;
}

export interface RunReviewInfo {
  readonly blockingFindings: readonly string[];
  readonly criteriaResults: readonly RunCriterionResult[];
  readonly reviewedSha: string;
  readonly summary: string;
  readonly verdict: "approve" | "request_changes" | "reject";
}

export interface RunScreenshot {
  readonly caption: string;
  readonly route: string;
  readonly url: string;
}

export interface RunStageEvent {
  readonly at: string;
  readonly detail: string;
  readonly stage: RunStage;
}

export interface RunRecord {
  readonly baseBranch: string;
  readonly branch: string;
  readonly checks: RunChecks | null;
  readonly completedAt: string | null;
  readonly diffGate: RunDiffGateInfo | null;
  readonly error: string | null;
  readonly events: readonly RunStageEvent[];
  readonly id: string;
  readonly issueNumber: number;
  readonly issueTitle: string;
  readonly issueUrl: string;
  readonly mode: "issue" | "ci_fix";
  readonly passes: number;
  readonly pr: RunPullRequest | null;
  readonly previews: readonly RunPreview[] | null;
  readonly repo: string;
  readonly review: RunReviewInfo | null;
  readonly runUrl: string | null;
  readonly screenshots: readonly RunScreenshot[];
  readonly sessionId: string;
  readonly stage: RunStage;
  readonly startedAt: string;
  readonly status: RunStatus;
  readonly triage: RunTriageInfo | null;
  readonly updatedAt: string;
  readonly version: number;
}

export type RunRecordPatch = Partial<
  Omit<
    RunRecord,
    "id" | "sessionId" | "repo" | "startedAt" | "version" | "events"
  >
> & {
  readonly appendEvent?: RunStageEvent;
};

const SAFE_RUN_ID = /^[A-Za-z0-9_-]{6,96}$/;

/** Guard Blob keys against traversal. */
export function isSafeRunId(id: string): boolean {
  return SAFE_RUN_ID.test(id);
}

/** Create a new run record when a workflow starts. */
export function newRunRecord(params: {
  readonly baseBranch: string;
  readonly branch: string;
  readonly id: string;
  readonly issueNumber: number;
  readonly issueTitle: string;
  readonly mode: "issue" | "ci_fix";
  readonly now?: string;
  readonly repo: string;
  readonly runUrl: string | null;
  readonly sessionId: string;
}): RunRecord {
  const now = params.now ?? new Date().toISOString();
  const pathSegment = params.mode === "ci_fix" ? "pull" : "issues";
  return {
    baseBranch: params.baseBranch,
    branch: params.branch,
    checks: null,
    completedAt: null,
    diffGate: null,
    error: null,
    events: [
      { at: now, detail: "Bound target and acquired lock", stage: "bind" },
    ],
    id: params.id,
    issueNumber: params.issueNumber,
    issueTitle: params.issueTitle,
    issueUrl: `https://github.com/${params.repo}/${pathSegment}/${params.issueNumber}`,
    mode: params.mode,
    passes: 0,
    pr: null,
    previews: null,
    repo: params.repo,
    review: null,
    runUrl: params.runUrl,
    screenshots: [],
    sessionId: params.sessionId,
    stage: "bind",
    startedAt: now,
    status: "running",
    triage: null,
    updatedAt: now,
    version: RUN_RECORD_VERSION,
  };
}

/** Merge a patch into an existing run record without losing prior events. */
export function applyRunPatch(
  existing: RunRecord,
  patch: RunRecordPatch,
  now: string = new Date().toISOString()
): RunRecord {
  const { appendEvent, ...rest } = patch;
  return {
    ...existing,
    ...rest,
    events: appendEvent ? [...existing.events, appendEvent] : existing.events,
    updatedAt: now,
  };
}

/** True when all recorded previews are in a terminal state. */
export function isPreviewSettled(
  previews: readonly RunPreview[] | null
): boolean {
  if (!previews || previews.length === 0) {
    return false;
  }
  return previews.every((preview) => preview.state !== "pending");
}

/** True when recorded checks have finished running. */
export function isChecksSettled(checks: RunChecks | null): boolean {
  return (
    checks !== null && checks.state !== "pending" && checks.state !== "none"
  );
}
