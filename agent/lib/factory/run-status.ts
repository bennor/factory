import { getVercelOidcToken } from "@vercel/oidc";
import { createGitHubClient } from "../github/api.js";
import {
  buildRunUrl,
  dashboardBaseFromToken,
  parseVercelPreviewComments,
  pickPreviewDeployments,
  previewFrom,
  previewsFromCommitStatuses,
  summariseChecks,
} from "./run-links.js";
import {
  isChecksSettled,
  isPreviewSettled,
  type RunChecks,
  type RunPreview,
  type RunPullRequest,
  type RunRecord,
} from "./run-record.js";
import { listRuns, patchRun, readRun } from "./run-store.js";

/**
 * Resolves live GitHub PR state, issue open/closed state, Vercel Preview
 * Deployment URLs, Check Runs, and Vercel Agent Runs dashboard links.
 */

export interface RunStatusView {
  readonly checks: RunChecks | null;
  readonly lookupErrors: readonly string[];
  readonly previews: readonly RunPreview[];
  readonly pullRequest: RunPullRequest | null;
  readonly runId: string;
  readonly runUrl: string | null;
  readonly skippedPreviews: readonly string[];
}

/** Build the Vercel Agent Runs link from the deployment's OIDC token claims. */
export async function dashboardRunUrl(
  sessionId: string
): Promise<string | null> {
  try {
    const token = await getVercelOidcToken();
    const base = dashboardBaseFromToken(token);
    return buildRunUrl(base ?? undefined, sessionId, process.env.VERCEL_ENV);
  } catch {
    return null;
  }
}

function pullRequestState(
  state: string,
  merged: boolean | undefined
): RunPullRequest["state"] {
  if (state === "open") {
    return "open";
  }
  return merged ? "merged" : "closed";
}

function statusForClosedPr(state: "merged" | "closed") {
  return state === "merged" ? ("completed" as const) : ("cancelled" as const);
}

function prClosedEventDetail(prNumber: number, state: "merged" | "closed") {
  return state === "merged"
    ? `Pull request #${prNumber} merged`
    : `Pull request #${prNumber} closed (cancelled)`;
}

const SYNC_TTL_MS = 10_000;
const MAX_CONCURRENT_SYNC = 20;
const syncCheckedAt = new Map<string, number>();

const OPEN_RUN_STATUSES = new Set<RunRecord["status"]>([
  "running",
  "awaiting_review",
  "needs_clarification",
]);

function shouldSyncRun(run: RunRecord, now: number, force: boolean): boolean {
  const hasOpenPr = run.pr?.state === "open";
  const isOpenStatus = OPEN_RUN_STATUSES.has(run.status);
  if (!(hasOpenPr || isOpenStatus)) {
    return false;
  }
  if (force) {
    return true;
  }
  const last = syncCheckedAt.get(run.id) ?? 0;
  return now - last >= SYNC_TTL_MS;
}

async function reconcileSingleRun(run: RunRecord): Promise<RunRecord | null> {
  const client = createGitHubClient(run.repo);
  const nowIso = new Date().toISOString();

  if (run.pr?.state === "open") {
    const livePr = await client.getPullRequest(run.pr.number);
    const prState = pullRequestState(livePr.state, livePr.merged);
    if (prState !== "open") {
      const closedPr: RunPullRequest = {
        draft: livePr.draft,
        number: livePr.number,
        state: prState,
        title: livePr.title,
        url: livePr.htmlUrl,
      };
      const nextStatus = statusForClosedPr(prState);
      const patched = await patchRun(run.id, {
        appendEvent: {
          at: nowIso,
          detail: prClosedEventDetail(livePr.number, prState),
          stage: "done",
        },
        completedAt: run.completedAt ?? nowIso,
        pr: closedPr,
        stage: "done",
        status: nextStatus,
      }).catch(() => null);
      return (
        patched ?? {
          ...run,
          completedAt: run.completedAt ?? nowIso,
          pr: closedPr,
          stage: "done",
          status: nextStatus,
        }
      );
    }
  }

  if (run.mode === "issue" && OPEN_RUN_STATUSES.has(run.status)) {
    const issue = await client.getIssue(run.issueNumber);
    if (issue.state !== "open") {
      const patched = await patchRun(run.id, {
        appendEvent: {
          at: nowIso,
          detail: `Issue #${run.issueNumber} closed (cancelled)`,
          stage: "done",
        },
        completedAt: run.completedAt ?? nowIso,
        stage: "done",
        status: "cancelled",
      }).catch(() => null);
      return (
        patched ?? {
          ...run,
          completedAt: run.completedAt ?? nowIso,
          stage: "done",
          status: "cancelled",
        }
      );
    }
  }

  return null;
}

/**
 * Reconcile open PRs and open issues on listed runs against GitHub so merged
 * PRs move to `completed`, closed PRs move to `cancelled`, and closed issues
 * move to `cancelled` immediately without requiring each detail page to load.
 */
export async function syncOpenPullRequestStates(
  runs: readonly RunRecord[],
  options?: { readonly force?: boolean }
): Promise<readonly RunRecord[]> {
  const now = Date.now();
  const force = options?.force === true;
  const candidates = runs
    .filter((run) => shouldSyncRun(run, now, force))
    .slice(0, MAX_CONCURRENT_SYNC);

  if (candidates.length === 0) {
    return runs;
  }

  for (const run of candidates) {
    syncCheckedAt.set(run.id, now);
  }

  const updates = new Map<string, RunRecord>();
  await Promise.allSettled(
    candidates.map(async (run) => {
      const updated = await reconcileSingleRun(run);
      if (updated) {
        updates.set(run.id, updated);
      }
    })
  );

  if (updates.size === 0) {
    return runs;
  }
  return runs.map((run) => updates.get(run.id) ?? run);
}

/** Mark all open runs for a closed GitHub issue as cancelled in Blob. */
export async function cancelOpenRunsForIssue(
  repoFullName: string,
  issueNumber: number
): Promise<void> {
  try {
    const { runs } = await listRuns(100);
    const matching = runs.filter(
      (run) =>
        run.repo === repoFullName &&
        run.issueNumber === issueNumber &&
        OPEN_RUN_STATUSES.has(run.status)
    );
    const nowIso = new Date().toISOString();
    await Promise.allSettled(
      matching.map((run) =>
        patchRun(run.id, {
          appendEvent: {
            at: nowIso,
            detail: `Issue #${issueNumber} closed on GitHub (cancelled)`,
            stage: "done",
          },
          completedAt: run.completedAt ?? nowIso,
          stage: "done",
          status: "cancelled",
        })
      )
    );
  } catch {
    // Best-effort webhook cancellation.
  }
}

function buildStatusView(params: {
  readonly checks: RunChecks | null;
  readonly lookupErrors: readonly string[];
  readonly previews: readonly RunPreview[];
  readonly pullRequest: RunPullRequest | null;
  readonly runId: string;
  readonly runUrl: string | null;
}): RunStatusView {
  return {
    checks: params.checks,
    lookupErrors: params.lookupErrors,
    previews: params.previews.filter((p) => p.state !== "skipped"),
    pullRequest: params.pullRequest,
    runId: params.runId,
    runUrl: params.runUrl,
    skippedPreviews: params.previews
      .filter((p) => p.state === "skipped")
      .map((p) => p.name),
  };
}

async function fetchLiveStatus(
  repo: string,
  prNumber: number,
  fallbackPreviews: readonly RunPreview[],
  fallbackChecks: RunChecks | null
): Promise<{
  readonly checks: RunChecks | null;
  readonly errors: readonly string[];
  readonly previews: readonly RunPreview[];
  readonly pullRequest: RunPullRequest;
}> {
  const client = createGitHubClient(repo);
  const livePr = await client.getPullRequest(prNumber);
  const pullRequest: RunPullRequest = {
    draft: livePr.draft,
    number: livePr.number,
    state: pullRequestState(livePr.state, livePr.merged),
    title: livePr.title,
    url: livePr.htmlUrl,
  };

  const errors: string[] = [];
  let previews: readonly RunPreview[] = fallbackPreviews;
  let checks: RunChecks | null = fallbackChecks;

  const [deploymentsRes, checksRes, statusesRes, commentsRes] =
    await Promise.allSettled([
      client.listDeployments(livePr.headSha),
      client.listCheckRunsDetailed(livePr.headSha),
      client.listCommitStatuses(livePr.headSha),
      client.listIssueComments(prNumber),
    ]);

  if (deploymentsRes.status === "fulfilled") {
    const picked = pickPreviewDeployments(deploymentsRes.value);
    const statuses = await Promise.all(
      picked.map((dep) =>
        client
          .listDeploymentStatuses(dep.id)
          .then((list) => list[0])
          .catch(() => undefined)
      )
    );
    previews = picked.map((dep, idx) => previewFrom(dep, statuses[idx]));
  }

  // Fallback when GitHub Deployments are disabled on the repo/team: read the
  // structured `vercel[bot]` PR comment or Vercel commit status.
  if (previews.length === 0 && commentsRes.status === "fulfilled") {
    previews = parseVercelPreviewComments(commentsRes.value);
  }
  if (previews.length === 0 && statusesRes.status === "fulfilled") {
    previews = previewsFromCommitStatuses(statusesRes.value);
  }
  if (previews.length === 0 && deploymentsRes.status === "rejected") {
    errors.push("Could not read preview deployments from GitHub.");
  }

  if (checksRes.status === "fulfilled" || statusesRes.status === "fulfilled") {
    checks = summariseChecks(
      checksRes.status === "fulfilled" ? checksRes.value : [],
      statusesRes.status === "fulfilled" ? statusesRes.value : []
    );
  } else {
    errors.push("Could not read check runs from GitHub.");
  }

  return { checks, errors, previews, pullRequest };
}

async function persistLiveStatusUpdate(
  record: RunRecord,
  live: Awaited<ReturnType<typeof fetchLiveStatus>>
): Promise<void> {
  if (live.pullRequest.state !== "open") {
    const closedState =
      live.pullRequest.state === "merged" ? "merged" : "closed";
    await patchRun(record.id, {
      appendEvent:
        record.pr?.state === "open"
          ? {
              at: new Date().toISOString(),
              detail: prClosedEventDetail(live.pullRequest.number, closedState),
              stage: "done",
            }
          : undefined,
      checks: live.checks,
      completedAt: record.completedAt ?? new Date().toISOString(),
      pr: live.pullRequest,
      previews: live.previews,
      stage: "done",
      status: statusForClosedPr(closedState),
    }).catch(() => undefined);
    return;
  }
  if (
    live.previews.length > 0 &&
    (record.previews === null || record.previews.length === 0)
  ) {
    await patchRun(record.id, {
      previews: live.previews,
    }).catch(() => undefined);
  }
}

/** Fetch live or settled PR, Preview Deployment, and Check status for one run. */
export async function resolveRunStatus(
  runId: string
): Promise<RunStatusView | null> {
  const record = await readRun(runId);
  if (!record) {
    return null;
  }

  const runUrl = record.runUrl ?? (await dashboardRunUrl(record.sessionId));
  if (!record.pr) {
    if (record.mode === "issue" && OPEN_RUN_STATUSES.has(record.status)) {
      await reconcileSingleRun(record).catch(() => undefined);
    }
    return buildStatusView({
      checks: record.checks,
      lookupErrors: [],
      previews: record.previews ?? [],
      pullRequest: null,
      runId: record.id,
      runUrl,
    });
  }

  const settled =
    record.pr.state !== "open" &&
    isPreviewSettled(record.previews) &&
    isChecksSettled(record.checks);
  if (settled) {
    return buildStatusView({
      checks: record.checks,
      lookupErrors: [],
      previews: record.previews ?? [],
      pullRequest: record.pr,
      runId: record.id,
      runUrl,
    });
  }

  try {
    const live = await fetchLiveStatus(
      record.repo,
      record.pr.number,
      record.previews ?? [],
      record.checks
    );
    await persistLiveStatusUpdate(record, live);
    return buildStatusView({
      checks: live.checks,
      lookupErrors: live.errors,
      previews: live.previews,
      pullRequest: live.pullRequest,
      runId: record.id,
      runUrl,
    });
  } catch (error) {
    return buildStatusView({
      checks: record.checks,
      lookupErrors: [
        error instanceof Error ? error.message : "GitHub status lookup failed.",
      ],
      previews: record.previews ?? [],
      pullRequest: record.pr,
      runId: record.id,
      runUrl,
    });
  }
}
