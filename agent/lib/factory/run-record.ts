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
  | "cancelled"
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
  readonly model?: string;
  readonly priority: string;
  readonly type: string;
}

export interface RunClassifierInfo {
  readonly model?: string;
  readonly questions: readonly string[];
  readonly summary: string;
}

export interface RunResearchInfo {
  readonly findings: readonly {
    readonly claim: string;
    readonly confidence: string;
    readonly notes: string;
  }[];
  readonly model?: string;
  readonly summary: string;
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
  readonly model?: string;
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

export interface RunStationEntry {
  readonly completedAt: string | null;
  readonly model?: string;
  readonly runUrl: string | null;
  readonly sessionId: string;
  readonly startedAt: string;
  readonly station: string;
  readonly status: "running" | "completed";
}

export interface RunAnalysisInfo {
  readonly acceptanceCriteria: readonly string[];
  readonly affectedSurface: readonly string[];
  readonly approach: string;
  readonly model?: string;
  readonly plan: readonly string[];
}

export interface RunImplementationInfo {
  readonly changes: readonly {
    readonly change: string;
    readonly path: string;
  }[];
  readonly model?: string;
  readonly pass: number;
  readonly pushed: boolean;
  readonly verification: readonly {
    readonly command: string;
    readonly result: string;
  }[];
}

export interface RunPassReview {
  readonly blockingFindings: readonly string[];
  readonly criteriaResults: RunReviewInfo["criteriaResults"];
  readonly headSha: string;
  readonly model?: string;
  readonly pass: number;
  readonly reviewedSha: string;
  readonly summary: string;
  readonly verdict: "approve" | "request_changes" | "reject";
}

export interface RunStepSummary {
  readonly at: string;
  readonly key: string;
  readonly model?: string;
  readonly station: string;
  readonly summary: string;
}

export interface RunPackageLookupInfo {
  readonly eligibleUpdates: number;
  readonly majorAvailable: number;
  readonly manifests: readonly string[];
  readonly minReleaseAgeHours: number;
  readonly packageManager: string;
  readonly skippedRecent: number;
  readonly totalPackages: number;
}

export interface RunRecord {
  readonly analysis?: RunAnalysisInfo | null;
  readonly baseBranch: string;
  readonly branch: string;
  readonly checks: RunChecks | null;
  readonly classifier?: RunClassifierInfo | null;
  readonly completedAt: string | null;
  readonly diffGate: RunDiffGateInfo | null;
  readonly error: string | null;
  readonly events: readonly RunStageEvent[];
  readonly id: string;
  readonly implementation?: RunImplementationInfo | null;
  readonly issueNumber: number;
  readonly issueTitle: string;
  readonly issueUrl: string;
  readonly mode: "issue" | "ci_fix";
  readonly orchestratorModel?: string;
  readonly packageLookup?: RunPackageLookupInfo | null;
  readonly passes: number;
  readonly passImplementations?: readonly RunImplementationInfo[];
  readonly passReviews?: readonly RunPassReview[];
  readonly pr: RunPullRequest | null;
  readonly previews: readonly RunPreview[] | null;
  readonly repo: string;
  readonly research?: RunResearchInfo | null;
  readonly review: RunReviewInfo | null;
  readonly runUrl: string | null;
  readonly screenshots: readonly RunScreenshot[];
  readonly sessionId: string;
  readonly stage: RunStage;
  readonly startedAt: string;
  readonly stationRuns?: readonly RunStationEntry[];
  readonly status: RunStatus;
  readonly stepSummaries?: readonly RunStepSummary[];
  readonly summary?: string | null;
  readonly summaryModel?: string;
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
  readonly appendPassImplementation?: RunImplementationInfo;
  readonly appendPassReview?: RunPassReview;
  readonly completeStation?: string;
  readonly upsertStationRun?: RunStationEntry;
  readonly upsertStepSummary?: RunStepSummary;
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
    analysis: null,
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
    implementation: null,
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
    stationRuns: [],
    status: "running",
    triage: null,
    updatedAt: now,
    version: RUN_RECORD_VERSION,
  };
}

function earliestIso(a: string, b: string): string {
  return a.localeCompare(b) <= 0 ? a : b;
}

/** Order subagent runs strictly chronologically by start time, then ULID session id. */
export function sortStationRuns(
  entries: readonly RunStationEntry[]
): readonly RunStationEntry[] {
  return [...entries].sort(
    (a, b) =>
      a.startedAt.localeCompare(b.startedAt) ||
      a.sessionId.localeCompare(b.sessionId)
  );
}

/** Upsert a child station run entry keyed by its Eve session id (monotonic: completed never reverts to running). */
export function mergeStationRun(
  existing: readonly RunStationEntry[],
  entry: RunStationEntry
): readonly RunStationEntry[] {
  const index = existing.findIndex(
    (item) => item.sessionId === entry.sessionId
  );
  if (index === -1) {
    return sortStationRuns([...existing, entry]);
  }
  const previous = existing[index];
  if (!previous) {
    return sortStationRuns([...existing, entry]);
  }
  const completed =
    previous.status === "completed" || entry.status === "completed";
  const merged: RunStationEntry = {
    ...previous,
    ...entry,
    completedAt: completed
      ? (previous.completedAt ?? entry.completedAt)
      : entry.completedAt,
    model: entry.model ?? previous.model,
    runUrl: entry.runUrl ?? previous.runUrl,
    startedAt: earliestIso(previous.startedAt, entry.startedAt),
    status: completed ? "completed" : "running",
  };
  return sortStationRuns([
    ...existing.slice(0, index),
    merged,
    ...existing.slice(index + 1),
  ]);
}

/** Merge multiple station run lists monotonically, sorted in exact execution order. */
export function mergeStationRunLists(
  base: readonly RunStationEntry[],
  incoming: readonly RunStationEntry[]
): readonly RunStationEntry[] {
  let acc: readonly RunStationEntry[] = base;
  for (const entry of incoming) {
    acc = mergeStationRun(acc, entry);
  }
  return sortStationRuns(acc);
}

function markStationCompleted(
  existing: readonly RunStationEntry[],
  station: string,
  now: string
): readonly RunStationEntry[] {
  const ordered = sortStationRuns(existing);
  let targetIndex = -1;
  for (let i = ordered.length - 1; i >= 0; i -= 1) {
    const entry = ordered[i];
    if (entry && entry.station === station && entry.status !== "completed") {
      targetIndex = i;
      break;
    }
  }
  if (targetIndex === -1) {
    return ordered;
  }
  return ordered.map((entry, index) =>
    index === targetIndex
      ? { ...entry, completedAt: entry.completedAt ?? now, status: "completed" }
      : entry
  );
}

function mergeStepSummary(
  existing: readonly RunStepSummary[],
  entry: RunStepSummary
): readonly RunStepSummary[] {
  const index = existing.findIndex((item) => item.key === entry.key);
  if (index === -1) {
    return [...existing, entry];
  }
  return [...existing.slice(0, index), entry, ...existing.slice(index + 1)];
}

/** Merge a patch into an existing run record without losing prior events. */
export function applyRunPatch(
  existing: RunRecord,
  patch: RunRecordPatch,
  now: string = new Date().toISOString()
): RunRecord {
  const {
    appendEvent,
    appendPassImplementation,
    appendPassReview,
    completeStation,
    upsertStationRun,
    upsertStepSummary,
    ...rest
  } = patch;
  let stationRuns: readonly RunStationEntry[] =
    rest.stationRuns ?? existing.stationRuns ?? [];
  if (upsertStationRun) {
    stationRuns = mergeStationRun(stationRuns, upsertStationRun);
  }
  if (completeStation) {
    stationRuns = markStationCompleted(stationRuns, completeStation, now);
  }
  const existingPassImpls = existing.passImplementations ?? [];
  const passImplementations = appendPassImplementation
    ? [
        ...existingPassImpls.filter(
          (i) => i.pass !== appendPassImplementation.pass
        ),
        appendPassImplementation,
      ].sort((a, b) => a.pass - b.pass)
    : (rest.passImplementations ?? existingPassImpls);
  const existingPassReviews = existing.passReviews ?? [];
  const passReviews = appendPassReview
    ? [
        ...existingPassReviews.filter((r) => r.pass !== appendPassReview.pass),
        appendPassReview,
      ].sort((a, b) => a.pass - b.pass)
    : (rest.passReviews ?? existingPassReviews);
  const existingStepSummaries = existing.stepSummaries ?? [];
  const stepSummaries = upsertStepSummary
    ? mergeStepSummary(existingStepSummaries, upsertStepSummary)
    : (rest.stepSummaries ?? existingStepSummaries);
  return {
    ...existing,
    ...rest,
    events: appendEvent ? [...existing.events, appendEvent] : existing.events,
    passImplementations,
    passReviews,
    stationRuns,
    stepSummaries,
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
