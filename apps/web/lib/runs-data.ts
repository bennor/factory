import type { RunRecord } from "../../../agent/lib/factory/run-record.js";
import {
  type RunStatusView,
  resolveRunStatus,
  syncOpenPullRequestStates,
} from "../../../agent/lib/factory/run-status.js";
import { listRuns, readRun } from "../../../agent/lib/factory/run-store.js";
import { ALLOWED_REPO_LIST } from "../../../agent/lib/repos.js";

/**
 * Dashboard data loader combining private Vercel Blob run records, live
 * GitHub PR / Preview / Check lookups, and an opt-in mock dataset for local UI
 * verification (`FACTORY_DASHBOARD_DATA=mock`).
 */

const MOCK_RUNS: readonly RunRecord[] = [
  {
    baseBranch: "main",
    branch: "factory/feat-1-extra-repayments",
    checks: {
      failed: 0,
      items: [
        {
          name: "typecheck",
          note: null,
          outcome: "passed",
          running: false,
          url: "https://github.com/bennor/banking-demo-app/actions",
        },
        {
          name: "vitest",
          note: "6 tests passed",
          outcome: "passed",
          running: false,
          url: "https://github.com/bennor/banking-demo-app/actions",
        },
      ],
      passed: 2,
      pending: 0,
      state: "passing",
      total: 2,
    },
    completedAt: "2026-12-06T03:42:00.000Z",
    diffGate: {
      filesChanged: 3,
      headSha: "7f3c9b2e1a4d5c6f8a9b0c1d2e3f4a5b6c7d8e9f",
      linesChanged: 118,
      passed: true,
      violations: [],
    },
    error: null,
    events: [
      {
        at: "2026-12-06T03:36:00.000Z",
        detail: "Bound target and acquired lock",
        stage: "bind",
      },
      {
        at: "2026-12-06T03:36:14.000Z",
        detail: "Triaged as feature (implement, medium)",
        stage: "triage",
      },
      {
        at: "2026-12-06T03:41:58.000Z",
        detail: "Opened signed draft PR #2",
        stage: "publish",
      },
    ],
    id: "wrun_01JEXAMPLE0000000001",
    issueNumber: 1,
    issueTitle: "Add extra monthly repayment field to repayment calculator",
    issueUrl: "https://github.com/bennor/banking-demo-app/issues/1",
    mode: "issue",
    passes: 1,
    pr: {
      draft: true,
      number: 2,
      state: "open",
      title: "Add extra monthly repayment field to repayment calculator",
      url: "https://github.com/bennor/banking-demo-app/pull/2",
    },
    previews: [
      {
        inspectorUrl:
          "https://vercel.com/vercel-internal-playground/banking-demo-app",
        name: "Preview",
        state: "ready",
        url: "https://banking-demo-app.playground-vercel.tools/calculators/repayments",
      },
    ],
    repo: "bennor/banking-demo-app",
    review: {
      blockingFindings: [],
      criteriaResults: [
        {
          criterion:
            "Extra monthly repayment defaults to 0 and reduces interest",
          evidence: "Verified via vitest and localhost Chromium render.",
          pass: true,
        },
        {
          criterion: "Negative extra repayments fail cleanly with validation",
          evidence: "Unit test asserts RangeError and inline message.",
          pass: true,
        },
      ],
      reviewedSha: "7f3c9b2e1a4d5c6f8a9b0c1d2e3f4a5b6c7d8e9f",
      summary:
        "Approved at head commit 7f3c9b2. Tests, build, and offline browser verification passed.",
      verdict: "approve",
    },
    runUrl:
      "https://vercel.com/vercel-internal-playground/bennor-factory/observability/agent-runs/wrun_01JEXAMPLE0000000001",
    screenshots: [],
    sessionId: "wrun_01JEXAMPLE0000000001",
    stage: "done",
    startedAt: "2026-12-06T03:36:00.000Z",
    status: "awaiting_review",
    triage: {
      appliedLabels: ["factory", "enhancement"],
      complexity: "small",
      lane: "implement",
      priority: "medium",
      type: "feature",
    },
    updatedAt: "2026-12-06T03:42:00.000Z",
    version: 1,
  },
];

export function isMockDataMode(): boolean {
  return process.env.FACTORY_DASHBOARD_DATA === "mock";
}

export async function loadDashboardRuns(options?: {
  readonly forceSync?: boolean;
}): Promise<{
  readonly allowedRepos: readonly string[];
  readonly isMock: boolean;
  readonly runs: readonly RunRecord[];
  readonly truncated: boolean;
}> {
  if (isMockDataMode()) {
    return {
      allowedRepos: ALLOWED_REPO_LIST.map((r) => r.fullName),
      isMock: true,
      runs: MOCK_RUNS,
      truncated: false,
    };
  }
  const { runs: rawRuns, truncated } = await listRuns(100);
  const runs = await syncOpenPullRequestStates(rawRuns, {
    force: options?.forceSync,
  }).catch(() => rawRuns);
  return {
    allowedRepos: ALLOWED_REPO_LIST.map((r) => r.fullName),
    isMock: false,
    runs,
    truncated,
  };
}

export async function loadDashboardRunDetail(id: string): Promise<{
  readonly isMock: boolean;
  readonly record: RunRecord;
  readonly siblingRuns: readonly RunRecord[];
  readonly status: RunStatusView;
} | null> {
  if (isMockDataMode()) {
    const match = MOCK_RUNS.find((run) => run.id === id);
    if (!match) {
      return null;
    }
    const siblingRuns = MOCK_RUNS.filter(
      (run) => run.repo === match.repo && run.issueNumber === match.issueNumber
    );
    return {
      isMock: true,
      record: match,
      siblingRuns,
      status: {
        checks: match.checks,
        lookupErrors: [],
        previews: match.previews ?? [],
        pullRequest: match.pr,
        runId: match.id,
        runUrl: match.runUrl,
        skippedPreviews: [],
      },
    };
  }

  const record = await readRun(id);
  if (!record) {
    return null;
  }
  const [statusRes, allRunsRes] = await Promise.all([
    resolveRunStatus(id),
    listRuns(100).catch(() => ({ runs: [record], truncated: false })),
  ]);
  const siblingRuns = allRunsRes.runs.filter(
    (run) => run.repo === record.repo && run.issueNumber === record.issueNumber
  );
  const status = statusRes ?? {
    checks: record.checks,
    lookupErrors: [],
    previews: record.previews ?? [],
    pullRequest: record.pr,
    runId: record.id,
    runUrl: record.runUrl,
    skippedPreviews: [],
  };
  const refreshed = (await readRun(id)) ?? record;
  const updatedRecord: RunRecord =
    status.pullRequest && status.pullRequest.state !== "open"
      ? {
          ...refreshed,
          completedAt: refreshed.completedAt ?? new Date().toISOString(),
          pr: status.pullRequest,
          stage: "done",
          status:
            status.pullRequest.state === "merged" ? "completed" : "cancelled",
        }
      : refreshed;
  return {
    isMock: false,
    record: updatedRecord,
    siblingRuns:
      siblingRuns.length > 0
        ? siblingRuns.map((item) =>
            item.id === updatedRecord.id ? updatedRecord : item
          )
        : [updatedRecord],
    status,
  };
}
