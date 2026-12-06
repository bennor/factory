import { decide } from "eve/ai";
import { createGitHubClient } from "../../github/api.js";
import { triageWorkItem } from "../../triage/decisions.js";
import { isOffered } from "../../triage/run.js";
import {
  buildIssueContextBody,
  countClarificationReplies,
} from "../discussion.js";
import type { TriageStageResult } from "../types.js";

const MAX_OFFERED_LABELS = 40;
const MAX_CLARIFICATION_ROUNDS = 2;

/**
 * Fetch the GitHub issue, trusted human follow-up comments, repository labels,
 * and duplicate candidates via REST API, run the closed-option decision model,
 * and apply validated labels.
 */
export async function runIssueTriage(
  repoFullName: string,
  issueNumber: number
): Promise<TriageStageResult> {
  "use step";

  const client = createGitHubClient(repoFullName);
  const [issue, comments, repoLabels] = await Promise.all([
    client.getIssue(issueNumber),
    client.listIssueComments(issueNumber).catch(() => []),
    client.listLabels(),
  ]);

  const contextBody = buildIssueContextBody(
    issue.body,
    issue.authorLogin,
    comments
  );

  const candidates = await client
    .searchIssues(issue.title, 8)
    .then((items) => items.filter((item) => item.number !== issueNumber))
    .catch(() => []);

  const offered = repoLabels
    .filter((label) => isOffered(label.name))
    .slice(0, MAX_OFFERED_LABELS);
  const labelsNotConsidered = Math.max(0, repoLabels.length - offered.length);

  const rawDecision = await triageWorkItem(
    { body: contextBody, title: issue.title },
    offered,
    candidates,
    { decide }
  );

  // Cap clarification at 2 rounds: once a trusted human has replied twice
  // after bot questions, proceed to the pipeline using sensible defaults.
  const decision =
    rawDecision.lane === "clarify" &&
    countClarificationReplies(issue.authorLogin, comments) >=
      MAX_CLARIFICATION_ROUNDS
      ? {
          ...rawDecision,
          actionable: true,
          lane: "pipeline" as const,
          needs_clarification: false,
        }
      : rawDecision;

  const existing = new Set(issue.labels.map((l) => l.toLowerCase()));
  const toApply = decision.labels.filter((l) => !existing.has(l.toLowerCase()));
  if (toApply.length > 0) {
    await client.addLabels(issueNumber, toApply);
  }

  return {
    issueBody: contextBody,
    issueTitle: issue.title,
    triage: {
      ...decision,
      applied_labels: toApply,
      duplicate_candidates: candidates,
      issue: {
        existing_labels: issue.labels,
        number: issue.number,
        state: issue.state,
        title: issue.title,
      },
      labels_not_considered: labelsNotConsidered,
    },
  };
}
