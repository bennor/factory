import { decide } from "eve/ai";
import { createGitHubClient } from "../../github/api.js";
import { triageWorkItem } from "../../triage/decisions.js";
import { isOffered } from "../../triage/run.js";
import type { TriageStageResult } from "../types.js";

const MAX_OFFERED_LABELS = 40;

/**
 * Fetch the GitHub issue, repository labels, and duplicate candidates via
 * REST API, run the closed-option decision model, and apply validated labels.
 */
export async function runIssueTriage(
  repoFullName: string,
  issueNumber: number
): Promise<TriageStageResult> {
  "use step";

  const client = createGitHubClient(repoFullName);
  const [issue, repoLabels] = await Promise.all([
    client.getIssue(issueNumber),
    client.listLabels(),
  ]);

  const candidates = await client
    .searchIssues(issue.title, 8)
    .then((items) => items.filter((item) => item.number !== issueNumber))
    .catch(() => []);

  const offered = repoLabels
    .filter((label) => isOffered(label.name))
    .slice(0, MAX_OFFERED_LABELS);
  const labelsNotConsidered = Math.max(0, repoLabels.length - offered.length);

  const decision = await triageWorkItem(
    { body: issue.body, title: issue.title },
    offered,
    candidates,
    { decide }
  );

  const existing = new Set(issue.labels.map((l) => l.toLowerCase()));
  const toApply = decision.labels.filter((l) => !existing.has(l.toLowerCase()));
  if (toApply.length > 0) {
    await client.addLabels(issueNumber, toApply);
  }

  return {
    issueBody: issue.body,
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

/** Post clarifying questions on the stamped issue when triage routes to clarify. */
export async function postClarificationQuestions(
  repoFullName: string,
  issueNumber: number,
  questions: readonly string[]
): Promise<void> {
  "use step";

  const client = createGitHubClient(repoFullName);
  const body = [
    "Before building this, a couple of details need clarification:",
    "",
    ...questions.map((q, index) => `${index + 1}. ${q}`),
    "",
    "Once answered, re-apply the factory label to restart the run.",
  ].join("\n");
  await client.createIssueComment(issueNumber, body);
}
