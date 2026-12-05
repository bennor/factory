import type { SessionAuthContext } from "eve/context";

/**
 * Constructed principal for unattended factory runs (an issue labeled
 * `factory` or a red CI run on a factory pull request).
 */
export const AUTONOMOUS_PRINCIPAL = "github:foreman-factory";

/**
 * Auth attribute marking a caller the dispatching channel decided to trust.
 */
export const TRUSTED_ATTRIBUTE = "trusted";

/**
 * Returns a copy of `auth` carrying the {@link TRUSTED_ATTRIBUTE} stamp.
 */
export function stampTrusted(auth: SessionAuthContext): SessionAuthContext {
  return {
    ...auth,
    attributes: { ...auth.attributes, [TRUSTED_ATTRIBUTE]: "true" },
  };
}

/**
 * Auth attribute carrying the issue or pull request number an unattended run
 * was dispatched from.
 */
export const INTAKE_ISSUE_ATTRIBUTE = "intakeIssue";

/**
 * Rewrites a channel auth into the unattended factory principal, carrying the
 * intake issue or pull request number.
 */
export function stampAutonomous(
  auth: SessionAuthContext,
  intakeIssue: number
): SessionAuthContext {
  return {
    ...auth,
    attributes: {
      ...auth.attributes,
      [INTAKE_ISSUE_ATTRIBUTE]: String(intakeIssue),
    },
    principalId: AUTONOMOUS_PRINCIPAL,
    principalType: "service",
  };
}

/**
 * Auth attribute marking an unattended run as the intake of one GitHub issue.
 */
export const WORK_ITEM_ATTRIBUTE = "factoryWorkItem";

/** The one value of {@link WORK_ITEM_ATTRIBUTE}. */
export const ISSUE_WORK_ITEM = "issue";

/**
 * Stamps an unattended run as the intake of a GitHub issue.
 */
export function stampIssueIntake(
  auth: SessionAuthContext,
  issue: number
): SessionAuthContext {
  const autonomous = stampAutonomous(auth, issue);
  return {
    ...autonomous,
    attributes: {
      ...autonomous.attributes,
      [WORK_ITEM_ATTRIBUTE]: ISSUE_WORK_ITEM,
    },
  };
}

/**
 * The issue an unattended run was started to work on.
 */
export function workItemIssue(auth: SessionAuthContext | null): number | null {
  return auth?.attributes[WORK_ITEM_ATTRIBUTE] === ISSUE_WORK_ITEM
    ? intakeIssueNumber(auth)
    : null;
}

/**
 * The issue number an unattended run was dispatched from.
 */
export function intakeIssueNumber(
  auth: SessionAuthContext | null
): number | null {
  if (!isAutonomous(auth)) {
    return null;
  }
  const stamped = auth?.attributes[INTAKE_ISSUE_ATTRIBUTE];
  if (typeof stamped !== "string" || stamped === "") {
    return null;
  }
  const issue = Number(stamped);
  return Number.isSafeInteger(issue) && issue > 0 ? issue : null;
}

/** Whether the session runs unattended under {@link AUTONOMOUS_PRINCIPAL}. */
export function isAutonomous(auth: SessionAuthContext | null): boolean {
  return auth !== null && auth.principalId === AUTONOMOUS_PRINCIPAL;
}

/**
 * Whether the dispatching channel stamped this caller as trusted.
 */
export function isTrusted(auth: SessionAuthContext | null): boolean {
  return auth !== null && auth.attributes[TRUSTED_ATTRIBUTE] === "true";
}

/**
 * Whether the session is the app principal eve stamps on
 * schedule-dispatched turns.
 */
export function isScheduleAppAuth(auth: SessionAuthContext | null): boolean {
  return (
    auth !== null &&
    auth.authenticator === "app" &&
    auth.principalId === "eve:app" &&
    auth.principalType === "runtime"
  );
}
