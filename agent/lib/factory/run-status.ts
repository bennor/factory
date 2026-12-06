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
import { patchRun, readRun } from "./run-store.js";

/**
 * Resolves live GitHub PR state, Vercel Preview Deployment URLs, Check Runs,
 * and the Vercel Agent Runs dashboard link for a single run detail view.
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

const PR_SYNC_TTL_MS = 15_000;
const MAX_CONCURRENT_PR_SYNC = 20;
const prSyncCheckedAt = new Map<string, number>();

function prClosedEventDetail(prNumber: number, state: "merged" | "closed") {
  return state === "merged"
    ? `Pull request #${prNumber} merged`
    : `Pull request #${prNumber} closed`;
}

/**
 * Reconcile open PRs on listed runs against GitHub so merged or closed PRs
 * transition out of `awaiting_review` into `completed` without requiring each
 * detail page to be visited first. Throttled per run to avoid API bursts.
 */
export async function syncOpenPullRequestStates(
  runs: readonly RunRecord[],
  options?: { readonly force?: boolean }
): Promise<readonly RunRecord[]> {
  const now = Date.now();
  const candidates = runs
    .filter((run) => {
      if (run.pr?.state !== "open") {
        return false;
      }
      if (run.status !== "awaiting_review" && run.status !== "completed") {
        return false;
      }
      if (options?.force) {
        return true;
      }
      const last = prSyncCheckedAt.get(run.id) ?? 0;
      return now - last >= PR_SYNC_TTL_MS;
    })
    .slice(0, MAX_CONCURRENT_PR_SYNC);

  if (candidates.length === 0) {
    return runs;
  }

  for (const run of candidates) {
    prSyncCheckedAt.set(run.id, now);
  }

  const updates = new Map<string, RunRecord>();
  await Promise.allSettled(
    candidates.map(async (run) => {
      if (!run.pr) {
        return;
      }
      const client = createGitHubClient(run.repo);
      const livePr = await client.getPullRequest(run.pr.number);
      const state = pullRequestState(livePr.state, livePr.merged);
      if (state === "open") {
        return;
      }
      const closedPr: RunPullRequest = {
        draft: livePr.draft,
        number: livePr.number,
        state,
        title: livePr.title,
        url: livePr.htmlUrl,
      };
      const patched = await patchRun(run.id, {
        appendEvent: {
          at: new Date().toISOString(),
          detail: prClosedEventDetail(livePr.number, state),
          stage: "done",
        },
        completedAt: run.completedAt ?? new Date().toISOString(),
        pr: closedPr,
        stage: "done",
        status: "completed",
      }).catch(() => null);
      updates.set(
        run.id,
        patched ?? {
          ...run,
          completedAt: run.completedAt ?? new Date().toISOString(),
          pr: closedPr,
          stage: "done",
          status: "completed",
        }
      );
    })
  );

  if (updates.size === 0) {
    return runs;
  }
  return runs.map((run) => updates.get(run.id) ?? run);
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
      status: "completed",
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
