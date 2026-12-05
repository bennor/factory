import type { SessionAuthContext } from "eve/context";

/** Constructed principal for unattended factory runs. */
export const AUTONOMOUS_PRINCIPAL = "github:foreman-factory";

/** Auth attribute marking a caller the dispatching channel decided to trust. */
export const TRUSTED_ATTRIBUTE = "trusted";

/** Auth attribute carrying the allowlisted `owner/repo` stamped at dispatch. */
export const FACTORY_REPO_ATTRIBUTE = "factoryRepo";

/** Auth attribute carrying the issue or pull request number stamped at dispatch. */
export const INTAKE_ISSUE_ATTRIBUTE = "intakeIssue";

/** Auth attribute marking an unattended run as the intake of one GitHub issue. */
export const WORK_ITEM_ATTRIBUTE = "factoryWorkItem";

/** The one value of {@link WORK_ITEM_ATTRIBUTE}. */
export const ISSUE_WORK_ITEM = "issue";

/** Stamp the validated target repository onto a session auth context. */
export function stampRepo(
  auth: SessionAuthContext,
  repo: string
): SessionAuthContext {
  return {
    ...auth,
    attributes: { ...auth.attributes, [FACTORY_REPO_ATTRIBUTE]: repo },
  };
}

/** Read back the server-stamped target repository, or null if absent. */
export function stampedRepo(auth: SessionAuthContext | null): string | null {
  const value = auth?.attributes[FACTORY_REPO_ATTRIBUTE];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** Returns a copy of `auth` carrying the {@link TRUSTED_ATTRIBUTE} stamp. */
export function stampTrusted(auth: SessionAuthContext): SessionAuthContext {
  return {
    ...auth,
    attributes: { ...auth.attributes, [TRUSTED_ATTRIBUTE]: "true" },
  };
}

/** Rewrites a channel auth into the unattended factory principal. */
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

/** Stamps an unattended run as the intake of a GitHub issue. */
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

/** The issue an unattended run was started to work on. */
export function workItemIssue(auth: SessionAuthContext | null): number | null {
  return auth?.attributes[WORK_ITEM_ATTRIBUTE] === ISSUE_WORK_ITEM
    ? intakeIssueNumber(auth)
    : null;
}

/** The issue or pull request number an unattended run was dispatched from. */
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

/** Whether the dispatching channel stamped this caller as trusted. */
export function isTrusted(auth: SessionAuthContext | null): boolean {
  return auth !== null && auth.attributes[TRUSTED_ATTRIBUTE] === "true";
}

/** Whether the session is the app principal eve stamps on schedule turns. */
export function isScheduleAppAuth(auth: SessionAuthContext | null): boolean {
  return (
    auth !== null &&
    auth.authenticator === "app" &&
    auth.principalId === "eve:app" &&
    auth.principalType === "runtime"
  );
}
