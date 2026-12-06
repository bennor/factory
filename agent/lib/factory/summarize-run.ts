import { generateText } from "ai";
import { MODELS } from "../models.js";
import type {
  RunRecord,
  RunRecordPatch,
  RunStepSummary,
} from "./run-record.js";

/**
 * Generates a crisp 1-paragraph summary for each completed workflow step using
 * a fast, low-cost model (`MODELS.summary`, Flash 3.8). Best-effort so
 * summarization never delays or fails delivery.
 */

const SUMMARY_TIMEOUT_MS = 8000;
const MIN_SUMMARY_CHARS = 24;
const SENTENCE_END = /[.!?]$/;
const STRAY_BACKTICKS = /`/g;
const WHITESPACE = /\s+/g;

export interface StepSummaryInput {
  readonly key: string;
  readonly payload: string;
  readonly station: string;
}

/** Extract the newly completed step (if any) from a run patch for summarization. */
export function extractStepSummaryInput(
  record: RunRecord,
  patch: RunRecordPatch
): StepSummaryInput | null {
  if (patch.pr) {
    return {
      key: "publish",
      payload: `Opened draft pull request #${patch.pr.number} (${patch.pr.title}) for issue #${record.issueNumber} in ${record.repo}. Review verdict: ${record.review?.verdict ?? "approve"}. Screenshots attached: ${record.screenshots.length}.`,
      station: "Publish",
    };
  }
  const passReview = patch.appendPassReview;
  if (passReview) {
    const passed = passReview.criteriaResults.filter((c) => c.pass).length;
    const total = passReview.criteriaResults.length;
    return {
      key: `reviewer-${passReview.pass}`,
      payload: [
        `Station: reviewer (pass ${passReview.pass}) on commit ${passReview.headSha.slice(0, 7)}.`,
        `Verdict: ${passReview.verdict}. Criteria passed: ${passed}/${total}.`,
        `Reviewer summary: ${passReview.summary}`,
        passReview.blockingFindings.length > 0
          ? `Blocking findings: ${passReview.blockingFindings.join(" | ")}`
          : "Blocking findings: none.",
      ].join("\n"),
      station: `Reviewer · pass ${passReview.pass}`,
    };
  }
  if (patch.diffGate && !patch.diffGate.passed) {
    const pass = Math.max(1, patch.passes ?? record.passes);
    return {
      key: `diff-gate-${pass}`,
      payload: `Diff gate failed on pass ${pass} (${patch.diffGate.filesChanged} files, ${patch.diffGate.linesChanged} lines, sha ${patch.diffGate.headSha.slice(0, 7)}). Violations: ${patch.diffGate.violations.join("; ")}`,
      station: `Diff gate · pass ${pass}`,
    };
  }
  const impl = patch.appendPassImplementation ?? patch.implementation;
  if (impl) {
    const files = impl.changes
      .map((c) => `${c.path}: ${c.change}`)
      .slice(0, 12)
      .join(" | ");
    const checks = impl.verification
      .map((v) => `${v.command} (${v.result})`)
      .join("; ");
    return {
      key: `implementer-${impl.pass}`,
      payload: [
        `Station: implementer (pass ${impl.pass}) on branch ${record.branch}.`,
        `Pushed: ${impl.pushed}. Files changed (${impl.changes.length}): ${files}`,
        checks ? `Verification: ${checks}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      station: `Implementer · pass ${impl.pass}`,
    };
  }
  if (patch.analysis) {
    return {
      key: "analyst",
      payload: [
        `Station: analyst for #${record.issueNumber} ${record.issueTitle}.`,
        `Approach: ${patch.analysis.approach}`,
        `Plan (${patch.analysis.plan.length} steps): ${patch.analysis.plan.slice(0, 8).join(" | ")}`,
        `Affected surface: ${patch.analysis.affectedSurface.join(", ")}`,
        `Acceptance criteria (${patch.analysis.acceptanceCriteria.length}): ${patch.analysis.acceptanceCriteria.slice(0, 6).join(" | ")}`,
      ].join("\n"),
      station: "Analyst",
    };
  }
  if (patch.research) {
    const findings = patch.research.findings
      .slice(0, 6)
      .map((f) => `${f.claim} (${f.confidence})`)
      .join(" | ");
    return {
      key: "researcher",
      payload: `Station: researcher. Summary: ${patch.research.summary}. Findings: ${findings}`,
      station: "Researcher",
    };
  }
  if (patch.packageLookup) {
    return {
      key: "package-lookup",
      payload: `Station: deterministic package lookup. Inspected ${patch.packageLookup.manifests.length} package.json manifest(s) (${patch.packageLookup.manifests.join(", ")}) using ${patch.packageLookup.packageManager}. Checked ${patch.packageLookup.totalPackages} packages with ${patch.packageLookup.minReleaseAgeHours}h release-age cooldown: ${patch.packageLookup.eligibleUpdates} eligible non-major updates, ${patch.packageLookup.skippedRecent} skipped (<${patch.packageLookup.minReleaseAgeHours}h old), ${patch.packageLookup.majorAvailable} newer major versions available.`,
      station: "Package lookup",
    };
  }
  if (patch.classifier) {
    return {
      key: "classifier",
      payload: `Station: classifier. Summary: ${patch.classifier.summary}. Clarifying questions (${patch.classifier.questions.length}): ${patch.classifier.questions.join(" | ")}`,
      station: "Classifier",
    };
  }
  if (patch.triage) {
    return {
      key: "triage",
      payload: `Station: triage for #${record.issueNumber} ${record.issueTitle}. Classified as type=${patch.triage.type}, lane=${patch.triage.lane}, priority=${patch.triage.priority}, complexity=${patch.triage.complexity}. Applied labels: ${patch.triage.appliedLabels.join(", ") || "none"}.`,
      station: "Triage",
    };
  }
  return null;
}

/** Generate a single-paragraph step summary via `MODELS.summary` (best-effort). */
export async function generateStepSummary(
  input: StepSummaryInput
): Promise<RunStepSummary | null> {
  try {
    const result = await generateText({
      abortSignal: AbortSignal.timeout(SUMMARY_TIMEOUT_MS),
      maxOutputTokens: 1024,
      model: MODELS.summary,
      prompt: input.payload,
      providerOptions: {
        google: {
          thinkingConfig: {
            thinkingBudget: 0,
          },
        },
      },
      system:
        "You summarize a single station's output from an automated software factory run. Write one concise paragraph (2 to 3 plain sentences) capturing what this station concluded, changed, verified, or flagged as blocking. Plain text only — no headings, no bullet points, no markdown, no backticks, no station name prefix.",
      temperature: 0.1,
    });
    const text = result.text
      .replace(STRAY_BACKTICKS, "")
      .replace(WHITESPACE, " ")
      .trim();
    if (
      text.length < MIN_SUMMARY_CHARS ||
      result.finishReason === "length" ||
      !SENTENCE_END.test(text)
    ) {
      return null;
    }
    return {
      at: new Date().toISOString(),
      key: input.key,
      model: MODELS.summary,
      station: input.station,
      summary: text,
    };
  } catch {
    return null;
  }
}
