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
  { key: "diff_gate", label: "Gate" },
  { key: "reviewer", label: "Review" },
] as const;

const STAGE_INDEX: Readonly<Record<RunStage, number>> = {
  analyst: 1,
  bind: 0,
  diff_gate: 3,
  done: 5,
  implementer: 2,
  publish: 5,
  research: 1,
  reviewer: 4,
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
  const isComplete =
    run.status === "completed" || run.status === "awaiting_review";
  const isFailed = FAILED_STATUSES.has(run.status);

  return PIPELINE_STEPS.map((step, index) => {
    if (isComplete) {
      return { key: step.key, label: step.label, state: "done" };
    }
    if (index < currentIdx) {
      return { key: step.key, label: step.label, state: "done" };
    }
    if (index === currentIdx || (isFailed && currentIdx >= 5 && index === 4)) {
      return {
        key: step.key,
        label: step.label,
        state: isFailed ? "failed" : "active",
      };
    }
    return { key: step.key, label: step.label, state: "pending" };
  });
}

export function taskTypeLabel(run: RunRecord): string {
  if (run.mode === "ci_fix") {
    return "ci_fix";
  }
  return run.triage?.type ?? "untriaged";
}
