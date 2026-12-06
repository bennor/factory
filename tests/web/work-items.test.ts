import { describe, expect, test } from "vitest";
import { newRunRecord } from "../../agent/lib/factory/run-record.js";
import {
  displayRunStatus,
  groupRunsByIssue,
  isCompletedRun,
  pipelineProgress,
} from "../../apps/web/lib/work-items.js";

describe("work-items grouping and pipeline progress", () => {
  test("collapses repeated runs on the same repo and issue, promoting active run first", () => {
    const run1 = {
      ...newRunRecord({
        baseBranch: "main",
        branch: "factory/issue-3-ui",
        id: "wrun_01JRUN000000000001",
        issueNumber: 3,
        issueTitle: "Clean up the UI",
        mode: "issue",
        now: "2026-12-06T02:00:00.000Z",
        repo: "bennor/banking-demo-app",
        runUrl: null,
        sessionId: "wrun_01JSESS00000000001",
      }),
      stage: "done" as const,
      status: "needs_clarification" as const,
    };
    const run2 = {
      ...newRunRecord({
        baseBranch: "main",
        branch: "factory/feat-3-ui",
        id: "wrun_01JRUN000000000002",
        issueNumber: 3,
        issueTitle: "Clean up the UI",
        mode: "issue",
        now: "2026-12-06T02:10:00.000Z",
        repo: "bennor/banking-demo-app",
        runUrl: null,
        sessionId: "wrun_01JSESS00000000002",
      }),
      stage: "implementer" as const,
      status: "running" as const,
    };
    const other = newRunRecord({
      baseBranch: "main",
      branch: "factory/feat-1-calc",
      id: "wrun_01JRUN000000000003",
      issueNumber: 1,
      issueTitle: "Add extra repayment field",
      mode: "issue",
      now: "2026-12-06T02:05:00.000Z",
      repo: "bennor/banking-demo-app",
      runUrl: null,
      sessionId: "wrun_01JSESS00000000003",
    });

    const items = groupRunsByIssue([run1, other, run2]);
    expect(items).toHaveLength(2);
    expect(items[0]?.key).toBe("bennor/banking-demo-app#3");
    expect(items[0]?.active).toBe(true);
    expect(items[0]?.latest.id).toBe(run2.id);
    expect(items[0]?.priorRuns.map((r) => r.id)).toEqual([run1.id]);
  });

  test("maps stage and status cleanly onto the 5 pipeline segments", () => {
    const building = {
      ...newRunRecord({
        baseBranch: "main",
        branch: "factory/feat-3-ui",
        id: "wrun_01JRUN000000000002",
        issueNumber: 3,
        issueTitle: "Clean up the UI",
        mode: "issue",
        now: "2026-12-06T02:10:00.000Z",
        repo: "bennor/banking-demo-app",
        runUrl: null,
        sessionId: "wrun_01JSESS00000000002",
      }),
      stage: "implementer" as const,
      status: "running" as const,
    };
    expect(pipelineProgress(building).map((s) => s.label)).toEqual([
      "Triage",
      "Plan",
      "Build",
      "Review",
      "Approve",
    ]);
    expect(pipelineProgress(building).map((s) => s.state)).toEqual([
      "done",
      "done",
      "active",
      "pending",
      "pending",
    ]);
    const awaiting = {
      ...building,
      stage: "done" as const,
      status: "awaiting_review" as const,
    };
    expect(pipelineProgress(awaiting).map((s) => s.state)).toEqual([
      "done",
      "done",
      "done",
      "done",
      "active",
    ]);
  });

  test("marks merged and closed PRs as closed/completed rather than awaiting review", () => {
    const base = newRunRecord({
      baseBranch: "main",
      branch: "factory/feat-1-calc",
      id: "wrun_01JRUN000000000004",
      issueNumber: 1,
      issueTitle: "Add extra repayment field",
      mode: "issue",
      now: "2026-12-06T02:05:00.000Z",
      repo: "bennor/banking-demo-app",
      runUrl: null,
      sessionId: "wrun_01JSESS00000000004",
    });

    const openPr = {
      ...base,
      pr: {
        draft: true,
        number: 2,
        state: "open" as const,
        title: "Add extra repayment field",
        url: "https://github.com/bennor/banking-demo-app/pull/2",
      },
      status: "awaiting_review" as const,
    };
    expect(isCompletedRun(openPr)).toBe(false);
    expect(displayRunStatus(openPr).label).toBe("Awaiting review");

    const mergedPr = {
      ...openPr,
      pr: { ...openPr.pr, draft: false, state: "merged" as const },
      status: "completed" as const,
    };
    expect(isCompletedRun(mergedPr)).toBe(true);
    expect(displayRunStatus(mergedPr)).toMatchObject({
      groupLabel: "Closed",
      label: "Closed (Merged)",
    });

    const closedPr = {
      ...openPr,
      pr: { ...openPr.pr, draft: false, state: "closed" as const },
      status: "awaiting_review" as const,
    };
    expect(isCompletedRun(closedPr)).toBe(true);
    expect(displayRunStatus(closedPr)).toMatchObject({
      groupLabel: "Cancelled",
      label: "Cancelled",
    });

    const cancelledRun = {
      ...base,
      status: "cancelled" as const,
    };
    expect(isCompletedRun(cancelledRun)).toBe(true);
    expect(displayRunStatus(cancelledRun)).toMatchObject({
      groupLabel: "Cancelled",
      label: "Cancelled",
    });
  });
});
