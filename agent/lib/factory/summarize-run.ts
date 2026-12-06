import { generateText } from "ai";
import { MODELS } from "../models.js";
import type {
  RunImplementationInfo,
  RunPassReview,
  RunRecord,
  RunRecordPatch,
} from "./run-record.js";

/**
 * Generates a single-paragraph plain-English summary of a run's progress so
 * far using a fast, low-cost model (`MODELS.summary`, Flash 3.8). Best-effort:
 * callers must tolerate `null` so summarization never slows or fails a run.
 */

const SUMMARY_TRIGGER_KEYS: readonly (keyof RunRecordPatch)[] = [
  "analysis",
  "classifier",
  "diffGate",
  "error",
  "implementation",
  "pr",
  "research",
  "review",
];

const SUMMARY_TIMEOUT_MS = 8000;

export function shouldRefreshSummary(patch: RunRecordPatch): boolean {
  for (const key of SUMMARY_TRIGGER_KEYS) {
    if (patch[key] !== undefined) {
      return true;
    }
  }
  return patch.status !== undefined && patch.status !== "running";
}

function collectImplementations(
  record: RunRecord
): readonly RunImplementationInfo[] {
  if (record.passImplementations && record.passImplementations.length > 0) {
    return record.passImplementations;
  }
  return record.implementation ? [record.implementation] : [];
}

function collectReviews(record: RunRecord): readonly RunPassReview[] {
  if (record.passReviews && record.passReviews.length > 0) {
    return record.passReviews;
  }
  if (!record.review) {
    return [];
  }
  return [{ ...record.review, headSha: "", pass: Math.max(1, record.passes) }];
}

function passSummaryLines(record: RunRecord): readonly string[] {
  const lines: string[] = [];
  for (const impl of collectImplementations(record)) {
    const checks = impl.verification
      .map((v) => `${v.command}: ${v.result}`)
      .join(", ");
    lines.push(
      `Implementer pass ${impl.pass}: ${impl.changes.length} files changed, pushed=${impl.pushed}${checks ? `, checks=[${checks}]` : ""}`
    );
  }
  if (record.diffGate) {
    const violations =
      record.diffGate.violations.length > 0
        ? `, violations=${record.diffGate.violations.join("; ")}`
        : "";
    lines.push(
      `Diff gate: passed=${record.diffGate.passed}, files=${record.diffGate.filesChanged}, lines=${record.diffGate.linesChanged}${violations}`
    );
  }
  for (const rev of collectReviews(record)) {
    const blocking =
      rev.blockingFindings.length > 0
        ? `, blocking=${rev.blockingFindings.join(" | ")}`
        : "";
    lines.push(
      `Reviewer pass ${rev.pass}: verdict=${rev.verdict}, summary=${rev.summary}${blocking}`
    );
  }
  return lines;
}

/** Build a compact, deterministic text digest of the run for the summarizer. */
export function buildRunSummaryDigest(record: RunRecord): string {
  const lines: string[] = [
    `Issue: #${record.issueNumber} ${record.issueTitle} (${record.repo})`,
    `Status: ${record.status}, Stage: ${record.stage}, Passes: ${record.passes}`,
  ];
  if (record.triage) {
    lines.push(
      `Triage: ${record.triage.type}, lane=${record.triage.lane}, priority=${record.triage.priority}, complexity=${record.triage.complexity}`
    );
  }
  if (record.classifier) {
    lines.push(
      `Classifier: ${record.classifier.summary} (questions: ${record.classifier.questions.join(" | ")})`
    );
  }
  if (record.research) {
    lines.push(
      `Research: ${record.research.summary} (${record.research.findings.length} findings)`
    );
  }
  if (record.analysis) {
    lines.push(
      `Analyst plan: ${record.analysis.approach} (${record.analysis.plan.length} steps, ${record.analysis.acceptanceCriteria.length} criteria)`
    );
  }
  lines.push(...passSummaryLines(record));
  if (record.pr) {
    lines.push(`PR: #${record.pr.number} (${record.pr.state})`);
  }
  if (record.error) {
    lines.push(`Error: ${record.error}`);
  }
  return lines.join("\n");
}

/** Synthesize a clean single-paragraph summary via `MODELS.summary` (best-effort). */
export async function generateRunSummary(
  record: RunRecord
): Promise<string | null> {
  try {
    const result = await generateText({
      abortSignal: AbortSignal.timeout(SUMMARY_TIMEOUT_MS),
      maxOutputTokens: 180,
      model: MODELS.summary,
      prompt: buildRunSummaryDigest(record),
      system:
        "You summarize software delivery runs for engineering operators. Write a single concise paragraph (2 to 4 plain sentences) describing what has completed so far, why any review pass requested changes or failed if applicable, and what is happening now or next. Plain text only, no headings, no bullet lists, no markdown formatting, no filler.",
      temperature: 0.1,
    });
    const text = result.text.replace(/\s+/g, " ").trim();
    return text.length > 0 ? text : null;
  } catch {
    return null;
  }
}
