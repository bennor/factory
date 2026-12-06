import type {
  RunRecord,
  RunStage,
  RunStatus,
} from "../../../agent/lib/factory/run-record.js";

/**
 * Pure grouping and stage-progress helpers for collapsing repeated runs on the
 * same `(repo, issueNumber)` into a single work item with expandable history.
 */

export interface WorkItem {
  readonly active: boolean;
  readonly issueNumber: number;
  readonly issueTitle: string;
  readonly issueUrl: string;
  readonly key: string;
  readonly latest: RunRecord;
  readonly priorRuns: readonly RunRecord[];
  readonly repo: string;
  readonly runs: readonly RunRecord[];
}

export type StepState = "done" | "active" | "failed" | "pending";

export interface PipelineStep {
  readonly key: string;
  readonly label: string;
  readonly state: StepState;
}

const PIPELINE_STEPS = [
  { key: "triage", label: "Triage" },
  { key: "analyst", label: "Plan" },
  { key: "implementer", label: "Build" },
  { key: "reviewer", label: "Review" },
  { key: "approve", label: "Approve" },
] as const;

const STAGE_INDEX: Readonly<Record<RunStage, number>> = {
  analyst: 1,
  bind: 0,
  diff_gate: 3,
  done: 5,
  implementer: 2,
  publish: 4,
  research: 1,
  reviewer: 3,
  triage: 0,
};

function compareRunsNewestFirst(a: RunRecord, b: RunRecord): number {
  const aRunning = a.status === "running" ? 1 : 0;
  const bRunning = b.status === "running" ? 1 : 0;
  if (aRunning !== bRunning) {
    return bRunning - aRunning;
  }
  return (
    b.startedAt.localeCompare(a.startedAt) ||
    b.updatedAt.localeCompare(a.updatedAt) ||
    b.id.localeCompare(a.id)
  );
}

/**
 * Group runs by `(repo, issueNumber)` so clarification restarts and retries
 * collapse into one work item with the active/latest run promoted to the head.
 */
export function groupRunsByIssue(runs: readonly RunRecord[]): WorkItem[] {
  const map = new Map<string, RunRecord[]>();
  for (const run of runs) {
    const key = `${run.repo}#${run.issueNumber}`;
    const bucket = map.get(key);
    if (bucket) {
      bucket.push(run);
    } else {
      map.set(key, [run]);
    }
  }

  const items: WorkItem[] = [];
  for (const [key, bucket] of map) {
    const ordered = [...bucket].sort(compareRunsNewestFirst);
    const [latest, ...priorRuns] = ordered;
    if (!latest) {
      continue;
    }
    items.push({
      active: latest.status === "running",
      issueNumber: latest.issueNumber,
      issueTitle: latest.issueTitle,
      issueUrl: latest.issueUrl,
      key,
      latest,
      priorRuns,
      repo: latest.repo,
      runs: ordered,
    });
  }

  return items.sort((a, b) => compareRunsNewestFirst(a.latest, b.latest));
}

const FAILED_STATUSES = new Set<RunStatus>(["exhausted", "failed", "rejected"]);

function stepStateForIndex(params: {
  readonly currentIdx: number;
  readonly index: number;
  readonly isAwaitingHuman: boolean;
  readonly isCancelled: boolean;
  readonly isComplete: boolean;
  readonly isFailed: boolean;
}): StepState {
  if (params.isComplete) {
    return "done";
  }
  if (params.isCancelled) {
    return params.index < Math.min(params.currentIdx, 4) ? "done" : "pending";
  }
  if (params.isAwaitingHuman) {
    return params.index < 4 ? "done" : "active";
  }
  if (params.index < params.currentIdx) {
    return "done";
  }
  if (
    params.index === params.currentIdx ||
    (params.isFailed && params.currentIdx >= 5 && params.index === 3)
  ) {
    return params.isFailed ? "failed" : "active";
  }
  return "pending";
}

/** Compute the 5-step geometric pipeline state for a run. */
export function pipelineProgress(run: RunRecord): readonly PipelineStep[] {
  if (run.status === "needs_clarification") {
    return PIPELINE_STEPS.map((step, index) => ({
      key: step.key,
      label: step.label,
      state: index === 0 ? "active" : "pending",
    }));
  }

  const currentIdx = STAGE_INDEX[run.stage] ?? 0;
  const isCancelled = run.status === "cancelled" || run.pr?.state === "closed";
  const isComplete = !isCancelled && isCompletedRun(run);
  const isAwaitingHuman =
    !(isComplete || isCancelled) && run.status === "awaiting_review";
  const isFailed = FAILED_STATUSES.has(run.status);

  return PIPELINE_STEPS.map((step, index) => ({
    key: step.key,
    label: step.label,
    state: stepStateForIndex({
      currentIdx,
      index,
      isAwaitingHuman,
      isCancelled,
      isComplete,
      isFailed,
    }),
  }));
}

export function taskTypeLabel(run: RunRecord): string {
  if (run.mode === "ci_fix") {
    return "ci_fix";
  }
  return run.triage?.type ?? "untriaged";
}

/** True when a run has finished, been cancelled, or its associated PR has been merged or closed. */
export function isCompletedRun(run: RunRecord): boolean {
  if (run.pr && run.pr.state !== "open") {
    return true;
  }
  return run.status === "completed" || run.status === "cancelled";
}

export interface DisplayStatus {
  readonly dot: string;
  readonly groupLabel: string;
  readonly label: string;
  readonly order: number;
}

/** Resolve human-readable run status, reflecting merged or closed PRs cleanly. */
export function displayRunStatus(run: RunRecord): DisplayStatus {
  if (run.pr?.state === "merged") {
    return {
      dot: "vbg-custom-dot-success",
      groupLabel: "Closed",
      label: "Closed (Merged)",
      order: 3,
    };
  }
  if (run.status === "cancelled" || run.pr?.state === "closed") {
    return {
      dot: "vbg-custom-dot-muted",
      groupLabel: "Cancelled",
      label: "Cancelled",
      order: 3,
    };
  }
  switch (run.status) {
    case "running":
      return {
        dot: "vbg-custom-dot-active",
        groupLabel: "Active",
        label: "Active",
        order: 0,
      };
    case "awaiting_review":
      return {
        dot: "vbg-custom-dot-review",
        groupLabel: "Awaiting review",
        label: "Awaiting review",
        order: 1,
      };
    case "needs_clarification":
      return {
        dot: "vbg-custom-dot-review",
        groupLabel: "Needs clarification",
        label: "Needs clarification",
        order: 2,
      };
    case "completed":
      return {
        dot: "vbg-custom-dot-success",
        groupLabel: "Completed",
        label: "Completed",
        order: 3,
      };
    case "exhausted":
      return {
        dot: "vbg-custom-dot-error",
        groupLabel: "Needs attention",
        label: "Needs attention",
        order: 4,
      };
    case "failed":
      return {
        dot: "vbg-custom-dot-error",
        groupLabel: "Failed",
        label: "Failed",
        order: 5,
      };
    case "rejected":
      return {
        dot: "vbg-custom-dot-error",
        groupLabel: "Rejected",
        label: "Rejected",
        order: 6,
      };
    default:
      return {
        dot: "vbg-custom-dot-muted",
        groupLabel: "Completed",
        label: "Completed",
        order: 3,
      };
  }
}
