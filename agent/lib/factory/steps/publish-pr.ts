import { createGitHubClient } from "../../github/api.js";
import { MODELS } from "../../models.js";
import { renderPullRequestBody } from "../prompts/pr-body.js";
import type {
  AnalystOutput,
  ComplianceEvidenceManifest,
  DiffGateResult,
  ImplementerOutput,
  ReviewerOutput,
} from "../types.js";

/**
 * Idempotently create a draft pull request (`draft: true` hardcoded) with
 * visual verification screenshots and a structured compliance evidence
 * manifest, then link the pull request on the originating issue.
 */
export async function publishDraftPr(params: {
  readonly analyst: AnalystOutput;
  readonly baseBranch: string;
  readonly branch: string;
  readonly diffGate: DiffGateResult;
  readonly implementer: ImplementerOutput;
  readonly issueNumber: number;
  readonly issueTitle: string;
  readonly repoFullName: string;
  readonly reviewer: ReviewerOutput;
  readonly rootSessionId: string;
}): Promise<{ readonly prNumber: number; readonly prUrl: string }> {
  "use step";

  const client = createGitHubClient(params.repoFullName);
  const existing = await client.listPullRequestsForHead(params.branch);
  if (existing[0]) {
    return { prNumber: existing[0].number, prUrl: existing[0].htmlUrl };
  }

  const manifest: ComplianceEvidenceManifest = {
    branch: params.branch,
    diffGate: {
      filesChanged: params.diffGate.filesChanged,
      linesChanged: params.diffGate.linesChanged,
      passed: params.diffGate.ok,
    },
    issueNumber: params.issueNumber,
    models: {
      implementer: MODELS.implementer,
      reviewer: MODELS.reviewer,
    },
    repo: params.repoFullName,
    reviewedSha: params.reviewer.reviewed_sha,
    schema: "factory-evidence-v1",
    screenshots: params.reviewer.screenshots,
    sessionId: params.rootSessionId,
    timestamp: new Date().toISOString(),
    verdict: params.reviewer.verdict,
  };

  const body = renderPullRequestBody({
    analyst: params.analyst,
    diffGate: params.diffGate,
    implementer: params.implementer,
    issueNumber: params.issueNumber,
    manifest,
    reviewer: params.reviewer,
  });

  const pr = await client.createDraftPullRequest({
    base: params.baseBranch,
    body,
    head: params.branch,
    title: params.issueTitle,
  });

  await client.createIssueComment(
    params.issueNumber,
    `Draft pull request opened: ${pr.htmlUrl} (reviewed commit \`${params.reviewer.reviewed_sha.slice(0, 12)}\`, ${params.reviewer.screenshots.length} visual check screenshot(s)).`
  );

  return { prNumber: pr.number, prUrl: pr.htmlUrl };
}
