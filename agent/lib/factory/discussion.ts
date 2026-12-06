/**
 * Pure helpers that fold trusted human follow-up comments and the factory's
 * own clarification questions into the issue context passed to triage and
 * downstream stations.
 */

const TRUSTED_ASSOCIATIONS = new Set(["COLLABORATOR", "MEMBER", "OWNER"]);
const MAX_DISCUSSION_CHARS = 8000;
const EVE_MARKER_PATTERN = /<!--\s*eve:github:[\s\S]*?-->/g;

export interface IssueCommentRecord {
  readonly authorAssociation: string;
  readonly authorLogin: string;
  readonly body: string;
  readonly createdAt: string;
  readonly isBot: boolean;
}

const isTrustedHuman = (
  comment: IssueCommentRecord,
  issueAuthorLogin: string
): boolean => {
  if (comment.isBot) {
    return false;
  }
  const authorLower = issueAuthorLogin.trim().toLowerCase();
  const loginLower = comment.authorLogin.trim().toLowerCase();
  return (
    TRUSTED_ASSOCIATIONS.has(comment.authorAssociation) ||
    (authorLower.length > 0 && loginLower === authorLower)
  );
};

/**
 * Count how many clarification rounds a trusted human has already answered
 * (a trusted human comment appearing after a bot message).
 */
export function countClarificationReplies(
  issueAuthorLogin: string,
  comments: readonly IssueCommentRecord[]
): number {
  let awaitingReply = false;
  let rounds = 0;
  for (const comment of comments) {
    if (comment.isBot) {
      awaitingReply = true;
      continue;
    }
    if (awaitingReply && isTrustedHuman(comment, issueAuthorLogin)) {
      rounds += 1;
      awaitingReply = false;
    }
  }
  return rounds;
}

/**
 * Keep human comments from repository maintainers (`OWNER`, `MEMBER`,
 * `COLLABORATOR`) or the original issue author, plus the bot's own prior
 * questions (stripped of eve marker comments) so numbered answers stay tied
 * to the questions they answered. Untrusted outside commenters are excluded.
 */
export function buildIssueContextBody(
  issueBody: string,
  issueAuthorLogin: string,
  comments: readonly IssueCommentRecord[]
): string {
  const kept: string[] = [];

  for (const comment of comments) {
    const cleaned = comment.body.replace(EVE_MARKER_PATTERN, "").trim();
    if (cleaned.length === 0) {
      continue;
    }
    if (comment.isBot) {
      kept.push(`[factory]: ${cleaned}`);
      continue;
    }
    if (!isTrustedHuman(comment, issueAuthorLogin)) {
      continue;
    }
    kept.push(`@${comment.authorLogin}: ${cleaned}`);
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
