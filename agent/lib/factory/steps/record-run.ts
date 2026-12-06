import { getWorkflowMetadata } from "eve/workflow";
import { MODELS } from "../../models.js";
import { newRunRecord, type RunRecordPatch } from "../run-record.js";
import { dashboardRunUrl } from "../run-status.js";
import { patchRun, writeRun, writeSessionRunIndex } from "../run-store.js";
import { generateRunSummary, shouldRefreshSummary } from "../summarize-run.js";

/**
 * Best-effort `"use step"` helpers recording workflow lifecycle events into
 * private Vercel Blob so the dashboard stays live without ever blocking a run.
 */

export async function startRunRecord(params: {
  readonly baseBranch: string;
  readonly branch: string;
  readonly issueNumber: number;
  readonly issueTitle: string;
  readonly mode: "issue" | "ci_fix";
  readonly repo: string;
  readonly sessionId: string;
}): Promise<string> {
  "use step";

  let id = params.sessionId;
  try {
    const meta = getWorkflowMetadata();
    if (meta.workflowRunId) {
      id = meta.workflowRunId;
    }
  } catch {
    // Local or test execution outside a Workflow runtime falls back to sessionId.
  }

  try {
    const runUrl = await dashboardRunUrl(params.sessionId);
    const record = newRunRecord({
      ...params,
      id,
      runUrl,
    });
    await Promise.all([
      writeRun(record),
      writeSessionRunIndex(params.sessionId, id),
    ]);
  } catch (error) {
    console.warn("[factory] Failed to write initial run record:", error);
  }
  return id;
}

export async function recordRunUpdate(
  runId: string,
  patch: RunRecordPatch
): Promise<void> {
  "use step";

  try {
    const updated = await patchRun(runId, patch);
    if (updated && shouldRefreshSummary(patch)) {
      const summary = await generateRunSummary(updated);
      if (summary) {
        await patchRun(runId, {
          summary,
          summaryModel: MODELS.summary,
        }).catch(() => undefined);
      }
    }
  } catch (error) {
    console.warn("[factory] Failed to patch run record:", error);
  }
}
