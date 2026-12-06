import type { SessionAuthContext } from "eve/context";
import { FatalError } from "eve/workflow";
import { createGitHubClient } from "../../github/api.js";
import { assertAllowedRepo, DEFAULT_FACTORY_REPO } from "../../repos.js";
import { intakeIssueNumber, isAutonomous, stampedRepo } from "../../trust.js";
import { buildBranchName, writeRunPin } from "../branch.js";
import { acquireRunLock } from "../lock.js";
import type { BoundTarget, FactoryMode } from "../types.js";

/**
 * Resolve and lock the authoritative target repository and work item.
 *
 * On unattended runs, model-supplied `repo` and `targetId` are ignored in
 * favour of server-stamped webhook attributes so prompt injection cannot
 * redirect the factory to another issue or repository.
 */
export async function bindTarget(params: {
  readonly auth: SessionAuthContext | null;
  readonly mode: FactoryMode;
  readonly requestedRepo?: string;
  readonly requestedTargetId?: number;
  readonly rootSessionId: string;
}): Promise<BoundTarget> {
  "use step";

  const { auth, mode, requestedRepo, requestedTargetId, rootSessionId } =
    params;
  const { repo, targetId } = resolveAuthoritativeTarget(
    auth,
    requestedRepo,
    requestedTargetId
  );

  const lockAcquired = await acquireRunLock(
    repo,
    mode,
    targetId,
    rootSessionId
  );
  if (!lockAcquired) {
    return {
      baseBranch: "main",
      branch: "",
      existingPrUrl: null,
      lockAcquired: false,
      mode,
      repo,
      rootSessionId,
      targetId,
    };
  }

  const client = createGitHubClient(repo.fullName);
  const baseBranch = await client.getDefaultBranch();

  if (mode === "ci_fix") {
    const pr = await client.getPullRequest(targetId);
    await writeRunPin({
      branch: pr.headRef,
      createdAt: new Date().toISOString(),
      repo: repo.fullName,
      rootSessionId,
    });
    return {
      baseBranch: pr.baseRef,
      branch: pr.headRef,
      existingPrUrl: pr.htmlUrl,
      lockAcquired: true,
      mode,
      repo,
      rootSessionId,
      targetId,
    };
  }

  const issue = await client.getIssue(targetId);
  const branch = buildBranchName("issue", targetId, issue.title);
  const openPrs = await client.listPullRequestsForHead(branch);
  const existingPrUrl = openPrs[0]?.htmlUrl ?? null;

  await writeRunPin({
    branch,
    createdAt: new Date().toISOString(),
    repo: repo.fullName,
    rootSessionId,
  });

  return {
    baseBranch,
    branch,
    existingPrUrl,
    lockAcquired: true,
    mode,
    repo,
    rootSessionId,
    targetId,
  };
}

/** Update the active run's pinned branch once triage classifies the work type. */
export async function updatePinnedBranch(
  rootSessionId: string,
  repoFullName: string,
  type: string,
  issueNumber: number,
  title: string
): Promise<string> {
  "use step";

  const branch = buildBranchName(type, issueNumber, title);
  await writeRunPin({
    branch,
    createdAt: new Date().toISOString(),
    repo: repoFullName,
    rootSessionId,
  });
  return branch;
}

/**
 * Pure target resolution exported for unit testing.
 * On unattended runs, fails closed if stamps are missing or mismatched.
 */
export function resolveAuthoritativeTarget(
  auth: SessionAuthContext | null,
  requestedRepo?: string,
  requestedTargetId?: number
): {
  readonly repo: ReturnType<typeof assertAllowedRepo>;
  readonly targetId: number;
} {
  if (isAutonomous(auth)) {
    const serverRepo = stampedRepo(auth);
    const serverTarget = intakeIssueNumber(auth);
    if (!serverRepo || serverTarget === null) {
      throw new FatalError(
        "Unattended factory run is missing server-stamped repository or issue number."
      );
    }
    if (
      requestedRepo &&
      requestedRepo.trim().toLowerCase() !== serverRepo.toLowerCase()
    ) {
      throw new FatalError(
        `Model-supplied repository '${requestedRepo}' does not match stamped '${serverRepo}'.`
      );
    }
    if (requestedTargetId !== undefined && requestedTargetId !== serverTarget) {
      throw new FatalError(
        `Model-supplied target #${requestedTargetId} does not match stamped #${serverTarget}.`
      );
    }
    return { repo: assertAllowedRepo(serverRepo), targetId: serverTarget };
  }

  const repoName =
    requestedRepo ?? stampedRepo(auth) ?? DEFAULT_FACTORY_REPO.fullName;
  if (
    requestedTargetId === undefined ||
    !Number.isSafeInteger(requestedTargetId) ||
    requestedTargetId <= 0
  ) {
    throw new FatalError(
      "A positive integer issue or pull request number is required."
    );
  }
  return { repo: assertAllowedRepo(repoName), targetId: requestedTargetId };
}
