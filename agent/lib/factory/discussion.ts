/**
 * Pure helper that folds trusted human follow-up comments on a GitHub issue
 * into the issue context body passed to triage and downstream stations.
 */

const TRUSTED_ASSOCIATIONS = new Set(["COLLABORATOR", "MEMBER", "OWNER"]);
const MAX_DISCUSSION_CHARS = 8000;

export interface IssueCommentRecord {
  readonly authorAssociation: string;
  readonly authorLogin: string;
  readonly body: string;
  readonly createdAt: string;
  readonly isBot: boolean;
}

/**
 * Keep human comments from repository maintainers (`OWNER`, `MEMBER`,
 * `COLLABORATOR`) or the original issue author, ignoring bot replies and
 * eve marker comments so clarification answers reach triage and stations.
 */
export function buildIssueContextBody(
  issueBody: string,
  issueAuthorLogin: string,
  comments: readonly IssueCommentRecord[]
): string {
  const authorLower = issueAuthorLogin.trim().toLowerCase();
  const kept: string[] = [];

  for (const comment of comments) {
    if (comment.isBot || comment.body.includes("<!-- eve:github:")) {
      continue;
    }
    const loginLower = comment.authorLogin.trim().toLowerCase();
    const trusted =
      TRUSTED_ASSOCIATIONS.has(comment.authorAssociation) ||
      (authorLower.length > 0 && loginLower === authorLower);
    if (!trusted) {
      continue;
    }
    const text = comment.body.trim();
    if (text.length === 0) {
      continue;
    }
    kept.push(`@${comment.authorLogin}: ${text}`);
  }

  if (kept.length === 0) {
    return issueBody;
  }

  // Keep the newest comments within the character budget.
  const selected: string[] = [];
  let total = 0;
  for (let i = kept.length - 1; i >= 0; i -= 1) {
    const entry = kept[i];
    if (!entry) {
      continue;
    }
    if (total + entry.length > MAX_DISCUSSION_CHARS && selected.length > 0) {
      break;
    }
    selected.unshift(entry);
    total += entry.length;
  }

  const base = issueBody.trim();
  const discussion = [
    "## Follow-up discussion and clarifications",
    ...selected,
  ].join("\n\n");
  return base.length > 0 ? `${base}\n\n${discussion}` : discussion;
}
