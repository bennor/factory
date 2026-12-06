import {
  defaultGitHubAuth,
  type GitHubCheckSuiteEvent,
  type GitHubComment,
  type GitHubInboundContext,
  type GitHubInboundResult,
  type GitHubIssueEvent,
} from "eve/channels/github";
import { FACTORY_BRANCH_PREFIX, FACTORY_LABEL } from "../constants.js";
import { cancelOpenRunsForIssue } from "../factory/run-status.js";
import { isAllowedRepo } from "../repos.js";
import {
  stampAutonomous,
  stampIssueIntake,
  stampRepo,
  stampTrusted,
} from "../trust.js";
import { mentionPattern, resolveBotName } from "./bot-name.js";

/**
 * The GitHub channel's dispatch hooks: who may start a factory run from
 * GitHub, as whom, and with what task.
 *
 * @remarks
 * These live apart from the channel file so they can be exercised directly:
 * they are where trust is decided, on the signed webhook, before any model
 * runs. `agent/channels/github.ts` wires them into `githubChannel` and
 * documents the channel as a whole.
 */

/**
 * Commenter roles allowed to start a session by mentioning the agent.
 *
 * @remarks
 * GitHub's `author_association` on the comment payload. Anything outside this
 * set (CONTRIBUTOR, FIRST_TIME_CONTRIBUTOR, NONE, MANNEQUIN) is a user the
 * repo hasn't trusted with write access, so their mentions are acknowledged
 * without dispatching.
 */
const TRUSTED_ASSOCIATIONS = new Set(["COLLABORATOR", "MEMBER", "OWNER"]);

/**
 * Replicates the channel's built-in ignore rules: eve's own marker comments,
 * bot authors, and the agent's own `<bot>[bot]` login.
 */
const isIgnoredComment = (comment: GitHubComment, botName: string): boolean => {
  if (comment.body.includes("<!-- eve:github:")) {
    return true;
  }
  const { author } = comment;
  if (author === undefined) {
    return false;
  }
  return (
    author.type === "Bot" ||
    author.login.toLowerCase() === `${botName.toLowerCase()}[bot]`
  );
};

const isTrustedCommenter = (comment: GitHubComment): boolean => {
  const association = comment.raw.author_association;
  return (
    typeof association === "string" && TRUSTED_ASSOCIATIONS.has(association)
  );
};

/**
 * Repository roles allowed to hand an issue to the factory by labeling it.
 *
 * @remarks
 * GitHub's fine-grained role names from the collaborator-permission endpoint.
 * Triage is the floor: it is the permission normally required to apply a
 * label by hand.
 */
const TRUSTED_LABELER_ROLES = new Set(["admin", "maintain", "write", "triage"]);

/**
 * Whether the webhook sender holds at least triage permission on the repo.
 *
 * @remarks
 * The issues webhook carries the issue author's association, never the
 * labeler's, and GitHub fires the `labeled` action even for labels attached
 * at creation time, which issue templates let unauthenticated reporters do.
 * Verifying the sender's permission against the API is what keeps the
 * unattended pipeline maintainer-triggered.
 *
 * @returns False on an API error too: it fails closed, and the event is
 * acknowledged without dispatching.
 */
const isTrustedLabeler = async (
  ctx: GitHubInboundContext
): Promise<boolean> => {
  try {
    const response = await ctx.github.request<{
      permission?: string;
      role_name?: string;
    }>({
      method: "GET",
      path: `/repos/${ctx.repository.owner}/${ctx.repository.name}/collaborators/${encodeURIComponent(ctx.sender.login)}/permission`,
    });
    if (!response.ok) {
      return false;
    }
    const role = response.body.role_name ?? response.body.permission;
    return typeof role === "string" && TRUSTED_LABELER_ROLES.has(role);
  } catch {
    return false;
  }
};

/**
 * Task injected into an unattended intake session (an issue labeled with the
 * factory label). The session starts with the issue's number and title
 * only; the orchestrator reads the rest itself.
 */
export const FACTORY_INTAKE_TASK = [
  `This issue was handed to the factory with the "${FACTORY_LABEL}" label, and this run is unattended.`,
  'Call the `factory` tool with `mode: "issue"` and the issue number, then report the structured outcome plainly.',
].join("\n\n");

/**
 * How many automated CI-fix attempts a factory pull request gets before the
 * factory pauses and hands the problem to a person.
 */
export const MAX_CI_FIX_ATTEMPTS = 2;

export const CI_FIX_TASK = [
  "A CI check suite failed on one of the factory's own draft pull requests. This run is unattended.",
  'Call the `factory` tool with `mode: "ci_fix"` and the pull request number, then report the structured outcome plainly.',
].join("\n\n");

/**
 * Red CI on one of the factory's own pull requests: dispatches an unattended
 * fix run, anchored to that pull request. Suites on branches people pushed
 * never dispatch.
 *
 * @returns The run to start, or null to acknowledge the event without one.
 */
export const onCheckSuite = (
  ctx: GitHubInboundContext,
  suite: GitHubCheckSuiteEvent
): GitHubInboundResult => {
  if (!isAllowedRepo(ctx.repository.fullName)) {
    return null;
  }
  const raw = suite.raw as {
    head_branch?: unknown;
    check_suite?: { head_branch?: unknown };
  };
  const headBranch = raw.head_branch ?? raw.check_suite?.head_branch;
  const [pullNumber] = suite.pullRequests;
  if (
    suite.action !== "completed" ||
    suite.conclusion !== "failure" ||
    pullNumber === undefined ||
    typeof headBranch !== "string" ||
    !headBranch.startsWith(FACTORY_BRANCH_PREFIX)
  ) {
    return null;
  }
  return {
    auth: stampRepo(
      stampAutonomous(defaultGitHubAuth(ctx), pullNumber),
      ctx.repository.fullName
    ),
    context: [CI_FIX_TASK],
  };
};

/**
 * A mention of the factory on a non-PR issue thread: dispatches an attended,
 * trusted run only for commenters the repository trusts (owner, member,
 * collaborator). Comments on pull requests or non-allowlisted repositories are
 * ignored.
 *
 * @returns The run to start, or null to acknowledge the event without one.
 */
export const onComment = async (
  ctx: GitHubInboundContext,
  comment: GitHubComment
): Promise<GitHubInboundResult> => {
  if (
    !isAllowedRepo(ctx.repository.fullName) ||
    ctx.conversation.kind !== "issue" ||
    ctx.conversation.pullRequestNumber !== null
  ) {
    return null;
  }
  const botName = await resolveBotName().catch(() => null);
  if (botName === null) {
    return null;
  }
  return !isIgnoredComment(comment, botName) &&
    mentionPattern(botName).test(comment.body) &&
    isTrustedCommenter(comment)
    ? {
        auth: stampRepo(
          stampTrusted(defaultGitHubAuth(ctx)),
          ctx.repository.fullName
        ),
      }
    : null;
};

/**
 * The factory label on an issue: dispatches the unattended pipeline, after
 * verifying that the repository is allowlisted and whoever applied the label
 * may triage the repository.
 *
 * @returns The run to start, or null to acknowledge the event without one.
 */
export const onIssue = async (
  ctx: GitHubInboundContext,
  issue: GitHubIssueEvent
): Promise<GitHubInboundResult> => {
  if (!isAllowedRepo(ctx.repository.fullName)) {
    return null;
  }
  if (issue.action === "closed") {
    await cancelOpenRunsForIssue(ctx.repository.fullName, issue.issueNumber);
    return null;
  }
  const { labels } = issue.raw as {
    labels?: ReadonlyArray<{ name?: unknown }>;
  };
  const hasFactoryLabel =
    Array.isArray(labels) &&
    labels.some((entry) => entry?.name === FACTORY_LABEL);
  if (
    issue.action !== "labeled" ||
    !hasFactoryLabel ||
    ctx.sender.type === "Bot" ||
    !(await isTrustedLabeler(ctx))
  ) {
    return null;
  }
  return {
    auth: stampRepo(
      stampIssueIntake(defaultGitHubAuth(ctx), issue.issueNumber),
      ctx.repository.fullName
    ),
    context: [FACTORY_INTAKE_TASK],
  };
};
