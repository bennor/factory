import { beforeEach, describe, expect, test } from "vitest";
import {
  buildRunUrl,
  dashboardBaseFromToken,
  parseVercelPreviewComments,
  pickPreviewDeployments,
  previewFrom,
  previewsFromCommitStatuses,
  safeUrl,
  summariseChecks,
} from "#lib/factory/run-links.js";
import {
  applyRunPatch,
  isSafeRunId,
  newRunRecord,
} from "#lib/factory/run-record.js";
import {
  deleteRun,
  listRuns,
  listStationRuns,
  patchRun,
  readRun,
  readRunIdForSession,
  resetRunMemory,
  writeRun,
  writeSessionRunIndex,
  writeStationRun,
} from "#lib/factory/run-store.js";

describe("run-record and run-store", () => {
  beforeEach(() => {
    resetRunMemory();
  });

  test("creates, patches, reads, and lists run records newest first", async () => {
    const first = newRunRecord({
      baseBranch: "main",
      branch: "factory/feat-1-repayment",
      id: "wrun_01JTESTFIRST000001",
      issueNumber: 1,
      issueTitle: "Add extra repayment calculator field",
      mode: "issue",
      now: "2026-12-06T01:00:00.000Z",
      repo: "bennor/banking-demo-app",
      runUrl:
        "https://vercel.com/vercel-internal-playground/bennor-factory/observability/agent-runs/wrun_01JTESTFIRST000001",
      sessionId: "wrun_01JTESTFIRST000001",
    });
    const second = newRunRecord({
      baseBranch: "main",
      branch: "factory/fix-2-rate",
      id: "wrun_01JTESTSECOND00002",
      issueNumber: 2,
      issueTitle: "Fix comparison rate rounding",
      mode: "issue",
      now: "2026-12-06T02:00:00.000Z",
      repo: "bennor/banking-demo-app",
      runUrl: null,
      sessionId: "wrun_01JTESTSECOND00002",
    });

    await writeRun(first);
    await writeRun(second);
    const patched = await patchRun(first.id, {
      appendEvent: {
        at: "2026-12-06T01:05:00.000Z",
        detail: "Opened signed draft PR #4",
        stage: "publish",
      },
      status: "awaiting_review",
    });

    expect(patched?.status).toBe("awaiting_review");
    expect(patched?.events).toHaveLength(2);
    expect((await readRun(first.id))?.status).toBe("awaiting_review");

    const listed = await listRuns(10);
    expect(listed.runs.map((r) => r.id)).toEqual([second.id, first.id]);
    expect(applyRunPatch(first, { passes: 2 }).passes).toBe(2);
  });

  test("indexes root session to run id and upserts child station runs", async () => {
    const run = newRunRecord({
      baseBranch: "main",
      branch: "factory/feat-1-repayment",
      id: "wrun_01JWORKFLOW00000001",
      issueNumber: 1,
      issueTitle: "Add extra repayment calculator field",
      mode: "issue",
      now: "2026-12-06T01:00:00.000Z",
      repo: "bennor/banking-demo-app",
      runUrl: null,
      sessionId: "wrun_01JROOTSESSION00001",
    });

    await writeRun(run);
    await writeSessionRunIndex(run.sessionId, run.id);
    expect(await readRunIdForSession(run.sessionId)).toBe(run.id);

    await patchRun(run.id, {
      upsertStationRun: {
        completedAt: null,
        runUrl:
          "https://vercel.com/vercel-internal-playground/bennor-factory/observability/agent-runs/wrun_01JANALYST000000001",
        sessionId: "wrun_01JANALYST000000001",
        startedAt: "2026-12-06T01:00:10.000Z",
        station: "analyst",
        status: "running",
      },
    });
    const completed = await patchRun(run.id, {
      upsertStationRun: {
        completedAt: "2026-12-06T01:01:00.000Z",
        runUrl:
          "https://vercel.com/vercel-internal-playground/bennor-factory/observability/agent-runs/wrun_01JANALYST000000001",
        sessionId: "wrun_01JANALYST000000001",
        startedAt: "2026-12-06T01:01:00.000Z",
        station: "analyst",
        status: "completed",
      },
    });

    expect(completed?.stationRuns).toHaveLength(1);
    expect(completed?.stationRuns?.[0]).toMatchObject({
      completedAt: "2026-12-06T01:01:00.000Z",
      startedAt: "2026-12-06T01:00:10.000Z",
      station: "analyst",
      status: "completed",
    });

    // Monotonicity: an out-of-order running write cannot regress a completed station.
    const outOfOrder = await patchRun(run.id, {
      upsertStationRun: {
        completedAt: null,
        runUrl: null,
        sessionId: "wrun_01JANALYST000000001",
        startedAt: "2026-12-06T01:00:10.000Z",
        station: "analyst",
        status: "running",
      },
    });
    expect(outOfOrder?.stationRuns?.[0]?.status).toBe("completed");

    // completeStation deterministically marks running station entries completed.
    await patchRun(run.id, {
      upsertStationRun: {
        completedAt: null,
        runUrl: null,
        sessionId: "wrun_01JIMPL000000000001",
        startedAt: "2026-12-06T01:02:00.000Z",
        station: "implementer",
        status: "running",
      },
    });
    const afterImpl = await patchRun(run.id, {
      completeStation: "implementer",
    });
    expect(afterImpl?.stationRuns?.[1]?.status).toBe("completed");
    expect(afterImpl?.stationRuns?.[1]?.completedAt).toBeTruthy();

    // Isolated station blobs merge cleanly into readRun without touching the main record.
    await writeStationRun(run.id, {
      completedAt: null,
      model: "openai/gpt-6.1-sol-fast",
      runUrl:
        "https://vercel.com/vercel-internal-playground/bennor-factory/observability/agent-runs/wrun_01JREV0000000000001",
      sessionId: "wrun_01JREV0000000000001",
      startedAt: "2026-12-06T01:03:00.000Z",
      station: "reviewer",
      status: "running",
    });
    expect(await listStationRuns(run.id)).toHaveLength(1);
    const merged = await readRun(run.id);
    expect(
      merged?.stationRuns?.find((s) => s.station === "reviewer")?.model
    ).toBe("openai/gpt-6.1-sol-fast");
    expect(merged?.stationRuns?.map((s) => s.station)).toEqual([
      "analyst",
      "implementer",
      "reviewer",
    ]);

    expect(await deleteRun(run.id)).toBe(true);
    expect(await readRun(run.id)).toBeNull();
  });

  test("rejects traversal run ids", () => {
    expect(isSafeRunId("wrun_01JTESTFIRST000001")).toBe(true);
    expect(isSafeRunId("../secret")).toBe(false);
    expect(isSafeRunId("a/b")).toBe(false);
  });
});

describe("run-links", () => {
  test("extracts dashboard base from OIDC JWT payload and builds Agent Runs URL", () => {
    const payload = Buffer.from(
      JSON.stringify({
        owner: "vercel-internal-playground",
        project: "bennor-factory",
      })
    ).toString("base64url");
    const fakeJwt = `header.${payload}.sig`;
    const base = dashboardBaseFromToken(fakeJwt);
    expect(base).toBe(
      "https://vercel.com/vercel-internal-playground/bennor-factory"
    );
    expect(
      buildRunUrl(base ?? undefined, "wrun_01JABCDEF1234567890", "production")
    ).toBe(
      "https://vercel.com/vercel-internal-playground/bennor-factory/observability/agent-runs/wrun_01JABCDEF1234567890"
    );
    expect(
      buildRunUrl(base ?? undefined, "wrun_01JABCDEF1234567890", "development")
    ).toBeNull();
  });

  test("picks newest preview deployment per environment and summarises checks", () => {
    const picked = pickPreviewDeployments([
      { created_at: "2026-12-06T01:00:00Z", environment: "Preview", id: 1 },
      { created_at: "2026-12-06T02:00:00Z", environment: "Preview", id: 2 },
      { created_at: "2026-12-06T03:00:00Z", environment: "Production", id: 3 },
    ]);
    expect(picked).toHaveLength(1);
    const [firstPicked] = picked;
    expect(firstPicked?.id).toBe(2);

    const preview = previewFrom(
      firstPicked as NonNullable<typeof firstPicked>,
      {
        environment_url: "https://banking-demo-app-git-feat.vercel.app",
        log_url:
          "https://vercel.com/vercel-internal-playground/banking-demo-app/123",
        state: "success",
      }
    );
    expect(preview.state).toBe("ready");
    expect(preview.url).toBe("https://banking-demo-app-git-feat.vercel.app");
    expect(safeUrl("javascript:alert(1)")).toBeNull();

    const summary = summariseChecks(
      [
        {
          conclusion: "success",
          html_url: "https://github.com/bennor/banking-demo-app/actions/runs/1",
          name: "typecheck",
          status: "completed",
        },
        {
          conclusion: "failure",
          html_url: "https://github.com/bennor/banking-demo-app/actions/runs/2",
          name: "vitest",
          output: { title: "1 test failed" },
          status: "completed",
        },
      ],
      [
        { context: "Vercel", state: "success" },
        { context: "security/codeql", state: "pending" },
      ]
    );
    expect(summary.state).toBe("failing");
    expect(summary.failed).toBe(1);
    expect(summary.passed).toBe(1);
    expect(summary.pending).toBe(1);
    expect(summary.items[0]?.name).toBe("vitest");
  });

  test("extracts preview URLs from vercel[bot] PR comments and Vercel commit statuses", () => {
    const encoded = Buffer.from(
      JSON.stringify({
        projects: [
          {
            inspectorUrl:
              "https://vercel.com/vercel-internal-playground/banking-demo-app/Fm59",
            name: "banking-demo-app",
            nextCommitStatus: "DEPLOYED",
            previewUrl: "banking-demo-app-git-feat.playground-vercel.tools",
          },
        ],
      })
    ).toString("base64");
    const fromComment = parseVercelPreviewComments([
      {
        authorLogin: "vercel[bot]",
        body: `[vc]: #sig:${encoded}\n[Preview](https://banking-demo-app-git-feat.playground-vercel.tools)`,
        isBot: true,
      },
    ]);
    expect(fromComment).toEqual([
      {
        inspectorUrl:
          "https://vercel.com/vercel-internal-playground/banking-demo-app/Fm59",
        name: "Preview – banking-demo-app",
        state: "ready",
        url: "https://banking-demo-app-git-feat.playground-vercel.tools",
      },
    ]);

    const fromStatus = previewsFromCommitStatuses([
      {
        context: "Vercel",
        description: "Deployment has completed",
        state: "success",
        target_url:
          "https://vercel.com/vercel-internal-playground/banking-demo-app/Fm59",
      },
    ]);
    expect(fromStatus[0]).toMatchObject({
      name: "Vercel",
      state: "ready",
      url: "https://vercel.com/vercel-internal-playground/banking-demo-app/Fm59",
    });
  });
});
