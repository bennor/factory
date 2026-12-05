import type { SessionAuthContext } from "eve/context";
import { labelDecision } from "../github/approval.js";
import { workItemIssue } from "../trust.js";
import {
  runTriage,
  type TriageDependencies,
  type TriageResult,
} from "./run.js";

/** What a run was started to work on, as far as dispatch knows. */
export interface PretriageTarget {
  readonly issueNumber: number;
  readonly kind: "issue";
}

/** How long pre-triage may hold up the first model call. */
export const PRETRIAGE_TIMEOUT_MS = 60_000;

/**
 * Decides whether a run is one to triage up front, from its dispatch stamps.
 */
export const pretriageTarget = (
  auth: SessionAuthContext | null,
  _message?: string
): PretriageTarget | null => {
  const issueNumber = workItemIssue(auth);
  return issueNumber === null ? null : { issueNumber, kind: "issue" };
};

const yesNo = (value: boolean): string => (value ? "yes" : "no");

const listed = (values: readonly string[]): string =>
  values.length === 0 ? "none" : values.join(", ");

/**
 * Writes the triage result as the instruction the orchestrator starts with.
 *
 * @remarks
 * Every value here is one the decision model chose from a closed list, a
 * label a maintainer named, or a number. The titles of the issue and of its
 * possible duplicates are left out on purpose: anyone can write those, and
 * an instruction is read with more weight than a tool's result.
 *
 * For an issue it also says what not to repeat. Each tool call is another
 * round trip to the orchestrator's model, and without being told, the
 * orchestrator reads the issue twice, lists the labels, and loads the
 * triage skill on every run. It does have to read the issue once: a
 * labeled-issue run starts with the issue's number and title only.
 */
export const pretriageInstruction = (
  target: PretriageTarget,
  result: TriageResult
): string =>
  [
    `Triage has already run for this work item${target.kind === "issue" ? ` (issue #${target.issueNumber})` : ""}, before your turn. Do not call triage_work_item for it again. Start from the lane below, as the triage section describes.`,
    "",
    `- lane: ${result.lane}`,
    `- type: ${result.type}`,
    `- priority: ${result.priority}`,
    `- complexity: ${result.complexity}`,
    `- actionable: ${yesNo(result.actionable)}`,
    `- needs_clarification: ${yesNo(result.needs_clarification)}`,
    `- needs_research: ${yesNo(result.needs_research)}`,
    target.kind === "issue"
      ? `- labels applied to the issue: ${listed(result.applied_labels)}`
      : `- repository labels that fit: ${listed(result.labels)}`,
    `- possible duplicates to read before acting on that lane: ${listed(result.duplicates.map((number) => `#${number}`))}`,
    ...(target.kind === "issue"
      ? [
          "",
          `- Read the issue once, with gh issue view ${target.issueNumber} --json title,body,author,state,comments. That is everything about it; do not read it a second time.`,
          "- Labels are settled. Do not list labels, and change one only to remove a label that is plainly wrong.",
          "- Load the triaging-issues skill only on the duplicate or clarify lane.",
        ]
      : []),
  ].join("\n");

/** Resolves to `fallback` if `work` has not settled in time. */
const within = <T>(work: Promise<T>, ms: number, fallback: T): Promise<T> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      }
    );
  });

/**
 * Triages the run's work item and returns the instruction for it.
 *
 * @remarks
 * Labels are a write, and this path has no tool approval in front of it,
 * so the label policy is asked here: labels are applied only when it lets
 * this caller apply them without a person (`labelDecision`). Today every
 * eligible run is unattended, where it does.
 *
 * @param auth - The turn's caller, for the label policy.
 * @param dependencies.timeoutMs - How long to wait. Defaults to
 * {@link PRETRIAGE_TIMEOUT_MS}.
 * @returns The instruction, or null when triage failed or ran out of time.
 */
export const pretriage = (
  target: PretriageTarget,
  auth: SessionAuthContext | null,
  dependencies: TriageDependencies & { readonly timeoutMs?: number }
): Promise<string | null> => {
  const { timeoutMs = PRETRIAGE_TIMEOUT_MS, ...triage } = dependencies;
  const request = {
    applyLabels: labelDecision(auth) === "not-applicable",
    issueNumber: target.issueNumber,
  };
  return within(
    runTriage(request, triage).then((result) =>
      pretriageInstruction(target, result)
    ),
    timeoutMs,
    null
  );
};
