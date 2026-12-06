import { createGitHubClient } from "../../github/api.js";

/**
 * Fast `"use step"` guard checked between workflow stages so closing a GitHub
 * issue stops an active run at the next step boundary without wasting further
 * model or sandbox passes. Fails open on transient API errors so network blips
 * do not abort live runs.
 */
export async function isIssueStillOpen(
  repoFullName: string,
  issueNumber: number
): Promise<boolean> {
  "use step";

  try {
    const client = createGitHubClient(repoFullName);
    const issue = await client.getIssue(issueNumber);
    return issue.state === "open";
  } catch {
    return true;
  }
}
