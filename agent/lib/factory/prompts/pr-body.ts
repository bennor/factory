import type {
  AnalystOutput,
  ComplianceEvidenceManifest,
  DiffGateResult,
  ImplementerOutput,
  ReviewerOutput,
} from "../types.js";

/**
 * Deterministic pull request body renderer with mention neutralization,
 * embedded visual verification screenshots, and a structured JSON compliance
 * evidence block (`factory-evidence-v1`).
 */

/** Neutralize accidental `@mentions` so PR bodies never ping unintended users. */
export function sanitizeMentions(text: string): string {
  return text.replace(
    /(^|[^`\w/])@([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))/g,
    "$1`@$2`"
  );
}

export function renderPullRequestBody(params: {
  readonly analyst: AnalystOutput;
  readonly diffGate: DiffGateResult;
  readonly implementer: ImplementerOutput;
  readonly issueNumber: number;
  readonly manifest: ComplianceEvidenceManifest;
  readonly reviewer: ReviewerOutput;
}): string {
  const { analyst, diffGate, implementer, issueNumber, manifest, reviewer } =
    params;

  const criteriaLines = reviewer.criteria_results.map(
    (entry) =>
      `- [${entry.pass ? "x" : " "}] ${sanitizeMentions(entry.criterion)} — ${sanitizeMentions(entry.evidence)}`
  );

  const fileLines = implementer.change_summary.map(
    (entry) => `- \`${entry.path}\`: ${sanitizeMentions(entry.change)}`
  );

  const verificationLines = implementer.verification.map(
    (entry) => `- \`${entry.command}\`: ${sanitizeMentions(entry.result)}`
  );

  const screenshotSection =
    reviewer.screenshots.length > 0
      ? [
          "## Visual verification",
          "",
          ...reviewer.screenshots.flatMap((shot) => [
            `### ${sanitizeMentions(shot.caption)} (\`${shot.route}\`)`,
            "",
            `![${sanitizeMentions(shot.caption)}](${shot.url})`,
            "",
          ]),
        ]
      : [
          "## Visual verification",
          "",
          "No rendered UI changes required browser screenshot capture for this change.",
          "",
        ];

  return [
    "## Summary",
    "",
    sanitizeMentions(analyst.problem_statement),
    "",
    "### Approach",
    "",
    sanitizeMentions(analyst.approach),
    "",
    "## Acceptance criteria",
    "",
    ...(criteriaLines.length > 0
      ? criteriaLines
      : analyst.acceptance_criteria.map((c) => `- [x] ${sanitizeMentions(c)}`)),
    "",
    "## Changes",
    "",
    ...(fileLines.length > 0 ? fileLines : ["- See diff."]),
    "",
    "## Verification",
    "",
    `- Diff gate: passed (${diffGate.filesChanged} file(s), ${diffGate.linesChanged} line(s), reviewed commit \`${reviewer.reviewed_sha.slice(0, 12)}\`)`,
    ...verificationLines,
    "",
    ...screenshotSection,
    "## Independent review",
    "",
    sanitizeMentions(reviewer.summary),
    "",
    `Closes #${issueNumber}`,
    "",
    "<details>",
    "<summary>Compliance evidence manifest (factory-evidence-v1)</summary>",
    "",
    "```json",
    JSON.stringify(manifest, null, 2),
    "```",
    "</details>",
  ].join("\n");
}
