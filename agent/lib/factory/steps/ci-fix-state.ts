import { decide } from "eve/ai";
import { FACTORY_BRANCH_PREFIX } from "../../constants.js";
import { createGitHubClient } from "../../github/api.js";
import { assertAllowedRepo } from "../../repos.js";
import { diagnoseCiFailure } from "../../triage/decisions.js";
import { claimCiFixAttempt, MAX_CI_FIX_ATTEMPTS } from "../lock.js";

export type CiFixPreparation =
  | { readonly action: "skip"; readonly reason: string }
  | { readonly action: "exhausted"; readonly reason: string }
  | { readonly action: "non_code"; readonly reason: string }
  | {
      readonly action: "fix";
      readonly attempt: number;
      readonly baseBranch: string;
      readonly branch: string;
      readonly diagnosisSummary: string;
      readonly failingChecks: readonly string[];
      readonly logExcerpt: string;
    };

/**
 * Verify that the target PR is an open bot-authored `factory/*` draft PR,
 * claim one atomic CI-fix attempt from Blob state (max 2), and diagnose
 * whether the failing check is a code issue.
 */
export async function prepareCiFix(
  repoFullName: string,
  pullNumber: number
): Promise<CiFixPreparation> {
  "use step";

  const repo = assertAllowedRepo(repoFullName);
  const client = createGitHubClient(repo.fullName);
  const pr = await client.getPullRequest(pullNumber);

  if (
    pr.state !== "open" ||
    !pr.draft ||
    !pr.authorLogin.endsWith("[bot]") ||
    !pr.headRef.startsWith(FACTORY_BRANCH_PREFIX)
  ) {
    return {
      action: "skip",
      reason: `PR #${pullNumber} is not an open bot-authored ${FACTORY_BRANCH_PREFIX}* draft PR.`,
    };
  }

  const runs = await client.listCheckRuns(pr.headSha);
  const failed = runs.filter(
    (run) => run.status === "completed" && run.conclusion === "failure"
  );
  if (failed.length === 0) {
    return {
      action: "skip",
      reason: `No failing check runs on head ${pr.headSha.slice(0, 12)}.`,
    };
  }

  const logChunks = await Promise.all(
    failed.slice(0, 3).map((run) => client.getFailedJobLogs(run.id))
  );
  const logExcerpt = logChunks
    .filter((chunk): chunk is string => Boolean(chunk))
    .join("\n\n");
  if (!logExcerpt) {
    return {
      action: "non_code",
      reason: `Failing checks (${failed.map((r) => r.name).join(", ")}) have no readable logs.`,
    };
  }

  const diagnosis = await diagnoseCiFailure(logExcerpt, { decide });

  if (!diagnosis.fix_with_code) {
    return {
      action: "non_code",
      reason: `Failing checks diagnosed as ${diagnosis.cause}; code changes will not fix it.`,
    };
  }

  const claimed = await claimCiFixAttempt(repo, pullNumber);
  if (!claimed.allowed) {
    return {
      action: "exhausted",
      reason: `Automated CI fixes paused after ${MAX_CI_FIX_ATTEMPTS} attempts.`,
    };
  }

  return {
    action: "fix",
    attempt: claimed.attempts,
    baseBranch: pr.baseRef,
    branch: pr.headRef,
    diagnosisSummary: `${diagnosis.cause}: ${failed.map((r) => r.name).join(", ")}`,
    failingChecks: failed.map((r) => r.name),
    logExcerpt,
  };
}
