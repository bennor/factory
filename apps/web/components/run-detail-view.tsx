"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type {
  RunChecks,
  RunPreview,
  RunPullRequest,
  RunRecord,
  RunStepSummary,
} from "../../../agent/lib/factory/run-record.js";
import type { RunStatusView } from "../../../agent/lib/factory/run-status.js";
import { MODELS } from "../../../agent/lib/models.js";
import { displayRunStatus } from "../lib/work-items.js";
import { PipelineBar } from "./pipeline-bar.js";
import { SubagentRunsTable } from "./subagent-runs-table.js";
import { VisualGallery } from "./visual-gallery.js";

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString("en-AU", {
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
    minute: "2-digit",
    month: "short",
    second: "2-digit",
    year: "numeric",
  });
}

function attemptSuffix(isLatest: boolean, status: RunRecord["status"]): string {
  if (!isLatest) {
    return "";
  }
  return status === "running" ? " (Active · Latest)" : " (Latest)";
}

function fallbackPreLoopSummaries(record: RunRecord): RunStepSummary[] {
  const items: RunStepSummary[] = [];
  if (record.triage) {
    const labels =
      record.triage.appliedLabels.length > 0
        ? ` Applied labels: ${record.triage.appliedLabels.join(", ")}.`
        : "";
    items.push({
      at: record.startedAt,
      key: "triage",
      station: "Triage",
      summary: `Classified as a ${record.triage.type} (${record.triage.priority} priority, ${record.triage.complexity} complexity, lane: ${record.triage.lane}).${labels}`,
    });
  }
  if (record.classifier) {
    items.push({
      at: record.updatedAt,
      key: "classifier",
      station: "Classifier",
      summary: `${record.classifier.summary} Asked ${record.classifier.questions.length} clarifying ${record.classifier.questions.length === 1 ? "question" : "questions"}.`,
    });
  }
  if (record.research) {
    items.push({
      at: record.updatedAt,
      key: "researcher",
      station: "Researcher",
      summary: `${record.research.summary} (${record.research.findings.length} ${record.research.findings.length === 1 ? "finding" : "findings"}).`,
    });
  }
  if (record.analysis) {
    items.push({
      at: record.updatedAt,
      key: "analyst",
      station: "Analyst",
      summary: `${record.analysis.approach} Produced a ${record.analysis.plan.length}-step plan covering ${record.analysis.affectedSurface.length} ${record.analysis.affectedSurface.length === 1 ? "file" : "files"} and ${record.analysis.acceptanceCriteria.length} acceptance criteria.`,
    });
  }
  return items;
}

function fallbackImplSummaries(record: RunRecord): RunStepSummary[] {
  const items: RunStepSummary[] = [];
  let implList = record.passImplementations ?? [];
  if (implList.length === 0 && record.implementation) {
    implList = [record.implementation];
  }
  for (const impl of implList) {
    const pushNote = impl.pushed ? " and pushed a signed commit" : "";
    items.push({
      at: record.updatedAt,
      key: `implementer-${impl.pass}`,
      station: `Implementer · pass ${impl.pass}`,
      summary: `Updated ${impl.changes.length} ${impl.changes.length === 1 ? "file" : "files"} on ${record.branch}${pushNote}. Ran ${impl.verification.length} verification ${impl.verification.length === 1 ? "check" : "checks"}.`,
    });
  }
  if (record.diffGate) {
    items.push({
      at: record.updatedAt,
      key: "diff-gate",
      station: "Diff gate",
      summary: record.diffGate.passed
        ? `Verified commit ${record.diffGate.headSha.slice(0, 7)} (${record.diffGate.filesChanged} files, ${record.diffGate.linesChanged} lines changed) with zero policy or secret violations.`
        : `Failed on commit ${record.diffGate.headSha.slice(0, 7)}: ${record.diffGate.violations.join("; ")}.`,
    });
  }
  return items;
}

function fallbackReviewSummaries(record: RunRecord): RunStepSummary[] {
  const items: RunStepSummary[] = [];
  let reviewList = record.passReviews ?? [];
  if (reviewList.length === 0 && record.review) {
    reviewList = [
      {
        ...record.review,
        headSha: record.diffGate?.headSha ?? "",
        pass: Math.max(1, record.passes),
      },
    ];
  }
  for (const rev of reviewList) {
    const passed = rev.criteriaResults.filter((c) => c.pass).length;
    items.push({
      at: record.updatedAt,
      key: `reviewer-${rev.pass}`,
      station: `Reviewer · pass ${rev.pass}`,
      summary: `Verdict: ${rev.verdict} (${passed}/${rev.criteriaResults.length} criteria passed). ${rev.summary}`,
    });
  }
  if (record.pr) {
    items.push({
      at: record.completedAt ?? record.updatedAt,
      key: "publish",
      station: "Publish",
      summary: `Opened pull request #${record.pr.number} (${record.pr.state}${record.pr.draft ? ", draft" : ""}) for human review.`,
    });
  }
  return items;
}

/** Build ordered per-step fallback summaries for runs created before Flash 3.8 step summaries. */
function buildFallbackStepSummaries(
  record: RunRecord
): readonly RunStepSummary[] {
  return [
    ...fallbackPreLoopSummaries(record),
    ...fallbackImplSummaries(record),
    ...fallbackReviewSummaries(record),
  ];
}

function LinkStrip({
  previews,
  pullRequest,
  record,
  runUrl,
}: {
  readonly previews: readonly RunPreview[];
  readonly pullRequest: RunPullRequest | null;
  readonly record: RunRecord;
  readonly runUrl: string | null;
}) {
  const rootModel = record.orchestratorModel ?? MODELS.orchestrator;
  return (
    <div className="vbg-custom-link-strip">
      <div className="vbg-custom-link-item">
        <span className="vbg-label">GitHub issue</span>
        <a
          className="vbg-custom-link"
          href={record.issueUrl}
          rel="noopener noreferrer"
          target="_blank"
        >
          {record.repo}#{record.issueNumber}
          {"\u00A0↗"}
        </a>
      </div>

      <div className="vbg-custom-link-item">
        <span className="vbg-label">Pull request</span>
        {pullRequest ? (
          <a
            className="vbg-custom-link"
            href={pullRequest.url}
            rel="noopener noreferrer"
            target="_blank"
          >
            PR #{pullRequest.number} ({pullRequest.state}
            {pullRequest.draft ? ", draft" : ""}){"\u00A0↗"}
          </a>
        ) : (
          <span className="vbg-meta">Not opened yet</span>
        )}
      </div>

      <div className="vbg-custom-link-item">
        <span className="vbg-label">Preview deployment</span>
        {previews.length > 0 ? (
          <div className="vbg-custom-links">
            {previews.map((preview) =>
              preview.url ? (
                <a
                  className="vbg-custom-link"
                  href={preview.url}
                  key={`${preview.name}-${preview.url}`}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {preview.name} ({preview.state}){"\u00A0↗"}
                </a>
              ) : (
                <span className="vbg-meta" key={preview.name}>
                  {preview.name} ({preview.state})
                </span>
              )
            )}
          </div>
        ) : (
          <span className="vbg-meta">None reported</span>
        )}
      </div>

      <div className="vbg-custom-link-item">
        <span className="vbg-label">Root Agent Run</span>
        {runUrl ? (
          <a
            className="vbg-custom-link"
            href={runUrl}
            rel="noopener noreferrer"
            target="_blank"
          >
            {record.status === "running"
              ? "Open root session\u00A0↗"
              : "Inspect root run\u00A0↗"}
          </a>
        ) : (
          <span className="vbg-meta">Unavailable</span>
        )}
        <span className="vbg-meta vbg-mono">{rootModel}</span>
      </div>
    </div>
  );
}

const SENTENCE_END = /[.!?]$/;
const STRAY_BACKTICKS = /`/g;
const UNDERSCORES = /_/g;

function cleanSummaryText(text: string): string {
  return text.replace(STRAY_BACKTICKS, "").trim();
}

function isCompleteSummary(text: string): boolean {
  const cleaned = cleanSummaryText(text);
  return cleaned.length >= 24 && SENTENCE_END.test(cleaned);
}

function mergeStepSummariesWithFallback(
  record: RunRecord
): readonly RunStepSummary[] {
  const fallback = buildFallbackStepSummaries(record);
  const generated = record.stepSummaries ?? [];
  if (generated.length === 0) {
    return fallback;
  }
  const fallbackByKey = new Map(fallback.map((item) => [item.key, item]));
  const seen = new Set<string>();
  const merged: RunStepSummary[] = [];
  for (const item of generated) {
    seen.add(item.key);
    const cleaned = cleanSummaryText(item.summary);
    if (isCompleteSummary(cleaned)) {
      merged.push({ ...item, summary: cleaned });
    } else {
      const fb = fallbackByKey.get(item.key);
      if (fb) {
        merged.push(fb);
      }
    }
  }
  for (const fb of fallback) {
    if (!seen.has(fb.key)) {
      merged.push(fb);
    }
  }
  return merged;
}

function formatVerdictLabel(verdict: string | undefined): string {
  if (verdict === "approve") {
    return "Approved";
  }
  if (verdict === "request_changes") {
    return "Changes requested";
  }
  if (verdict === "reject") {
    return "Rejected";
  }
  return "Pending";
}

function capitalizeWord(value: string): string {
  if (!value) {
    return value;
  }
  return (
    value.charAt(0).toUpperCase() + value.slice(1).replace(UNDERSCORES, " ")
  );
}

function diffGateValue(record: RunRecord): string {
  if (!record.diffGate) {
    return "Pending";
  }
  return record.diffGate.passed ? "Passed" : "Failed";
}

function SummaryMetricsGrid({ record }: { readonly record: RunRecord }) {
  const latestReview = record.review;
  if (!(record.triage || record.diffGate || latestReview)) {
    return null;
  }
  const criteria = latestReview?.criteriaResults ?? [];
  const passedCount = criteria.filter((c) => c.pass).length;
  return (
    <div className="vbg-custom-summary-strip">
      <div className="vbg-custom-summary-stat">
        <span className="vbg-label">Triage</span>
        <span className="vbg-custom-summary-stat-val">
          {capitalizeWord(record.triage?.type ?? record.mode)}
        </span>
        <span className="vbg-meta">
          {record.triage
            ? `${record.triage.priority} priority · ${record.triage.complexity}`
            : "Pending triage"}
        </span>
      </div>
      <div className="vbg-custom-summary-stat">
        <span className="vbg-label">Diff gate</span>
        <span className="vbg-custom-summary-stat-val">
          {diffGateValue(record)}
        </span>
        <span className="vbg-meta vbg-mono">
          {record.diffGate
            ? `${record.diffGate.filesChanged} files · ${record.diffGate.headSha.slice(0, 7)}`
            : `${record.passes} ${record.passes === 1 ? "pass" : "passes"}`}
        </span>
      </div>
      <div className="vbg-custom-summary-stat">
        <span className="vbg-label">Review</span>
        <span className="vbg-custom-summary-stat-val">
          {formatVerdictLabel(latestReview?.verdict)}
        </span>
        <span className="vbg-meta">
          {record.passes} {record.passes === 1 ? "pass" : "passes"} run
        </span>
      </div>
      <div className="vbg-custom-summary-stat">
        <span className="vbg-label">Criteria passed</span>
        <span className="vbg-custom-summary-stat-val vbg-mono">
          {criteria.length > 0
            ? `${passedCount} / ${criteria.length}`
            : "Pending"}
        </span>
        <span className="vbg-meta">Independent check</span>
      </div>
    </div>
  );
}

function attentionHeading(status: RunRecord["status"]): string {
  if (status === "exhausted") {
    return "Why this run needs attention (max passes reached)";
  }
  if (status === "rejected") {
    return "Why the reviewer rejected this run";
  }
  return "Run error";
}

function WorkSummarySection({ record }: { readonly record: RunRecord }) {
  const stepSummaries = mergeStepSummariesWithFallback(record);
  const blockingFindings = record.review?.blockingFindings ?? [];
  const diffViolations = record.diffGate?.violations ?? [];

  return (
    <section className="vbg-custom-panel">
      <div className="vbg-custom-panel-head">
        <h2 className="vbg-custom-panel-title">Work so far</h2>
        <span className="vbg-custom-group-count vbg-mono">
          {stepSummaries.length > 0
            ? `${stepSummaries.length} ${stepSummaries.length === 1 ? "step" : "steps"}`
            : `stage ${record.stage}`}
        </span>
      </div>

      {record.error ||
      blockingFindings.length > 0 ||
      diffViolations.length > 0 ? (
        <div className="vbg-custom-panel-body">
          {record.error ? (
            <div className="vbg-custom-attention-box" role="alert">
              <p className="vbg-custom-attention-title">
                {attentionHeading(record.status)}
              </p>
              <p className="vbg-custom-attention-body">{record.error}</p>
            </div>
          ) : null}

          {blockingFindings.length > 0 ? (
            <div className="vbg-flow">
              <h3 className="vbg-heading-16">Latest blocking findings</h3>
              <ul className="vbg-custom-ordered">
                {blockingFindings.map((finding) => (
                  <li key={finding}>{finding}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {diffViolations.length > 0 ? (
            <div className="vbg-flow">
              <h3 className="vbg-heading-16">Diff gate violations</h3>
              <ul className="vbg-custom-ordered">
                {diffViolations.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      {stepSummaries.length > 0 ? (
        <ol className="vbg-custom-step-ledger">
          {stepSummaries.map((item, index) => (
            <li className="vbg-custom-step-ledger-row" key={item.key}>
              <div className="vbg-custom-step-ledger-label">
                <span className="vbg-custom-step-index vbg-mono">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="vbg-custom-step-station">{item.station}</span>
              </div>
              <p className="vbg-custom-step-ledger-body">{item.summary}</p>
            </li>
          ))}
        </ol>
      ) : (
        <div className="vbg-custom-panel-body">
          <p className="vbg-custom-summary-text">
            Run is currently in stage {record.stage}. Step summaries appear here
            as each station completes.
          </p>
        </div>
      )}

      <SummaryMetricsGrid record={record} />
    </section>
  );
}

function ChecksSection({ checks }: { readonly checks: RunChecks | null }) {
  if (!checks || checks.items.length === 0) {
    return null;
  }
  return (
    <section className="vbg-custom-panel">
      <div className="vbg-custom-panel-head">
        <h2 className="vbg-custom-panel-title">Checks ({checks.state})</h2>
        <span className="vbg-custom-group-count vbg-mono">
          {checks.passed}/{checks.total} passed
        </span>
      </div>
      <div className="vbg-table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Check</th>
              <th scope="col">Outcome</th>
              <th scope="col">Details</th>
            </tr>
          </thead>
          <tbody>
            {checks.items.map((item) => (
              <tr key={`${item.name}-${item.url ?? ""}`}>
                <td>
                  {item.url ? (
                    <a
                      className="vbg-custom-link"
                      href={item.url}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      {item.name}
                      {"\u00A0↗"}
                    </a>
                  ) : (
                    item.name
                  )}
                </td>
                <td>{item.outcome}</td>
                <td>{item.note ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function RunDetailView({
  initialRecord,
  initialSiblings,
  initialStatus,
}: {
  readonly initialRecord: RunRecord;
  readonly initialSiblings: readonly RunRecord[];
  readonly initialStatus: RunStatusView;
}) {
  const router = useRouter();
  const [record, setRecord] = useState<RunRecord>(initialRecord);
  const [siblings, setSiblings] =
    useState<readonly RunRecord[]>(initialSiblings);
  const [status, setStatus] = useState<RunStatusView>(initialStatus);
  const [refreshing, setRefreshing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const response = await fetch(
        `/api/runs/${encodeURIComponent(record.id)}`,
        {
          cache: "no-store",
        }
      );
      if (response.ok) {
        const payload = (await response.json()) as {
          readonly record?: RunRecord;
          readonly siblingRuns?: readonly RunRecord[];
          readonly status?: RunStatusView;
        };
        if (payload.record) {
          setRecord(payload.record);
        }
        if (payload.siblingRuns) {
          setSiblings(payload.siblingRuns);
        }
        if (payload.status) {
          setStatus(payload.status);
        }
      }
    } finally {
      setRefreshing(false);
    }
  }, [record.id]);

  const handleRefreshClick = useCallback(() => {
    refresh().catch(() => undefined);
  }, [refresh]);

  const handleDeletePrompt = useCallback(() => {
    setConfirmingDelete(true);
  }, []);

  const handleDeleteCancel = useCallback(() => {
    setConfirmingDelete(false);
  }, []);

  const handleDeleteConfirm = useCallback(async () => {
    setDeleting(true);
    try {
      const response = await fetch(
        `/api/runs/${encodeURIComponent(record.id)}`,
        { method: "DELETE" }
      );
      if (response.ok) {
        router.push("/");
        router.refresh();
      }
    } finally {
      setDeleting(false);
      setConfirmingDelete(false);
    }
  }, [record.id, router]);

  const handleDeleteClick = useCallback(() => {
    handleDeleteConfirm().catch(() => undefined);
  }, [handleDeleteConfirm]);

  useEffect(() => {
    if (record.status !== "running") {
      return;
    }
    const timer = setInterval(() => {
      refresh().catch(() => undefined);
    }, 5000);
    return () => clearInterval(timer);
  }, [record.status, refresh]);

  const effectivePr = status.pullRequest ?? record.pr;
  let effectiveStatus = record.status;
  if (effectivePr && effectivePr.state !== "open") {
    effectiveStatus =
      effectivePr.state === "merged" ? "completed" : "cancelled";
  }
  const effectiveRecord: RunRecord =
    effectivePr && effectivePr !== record.pr
      ? {
          ...record,
          pr: effectivePr,
          status: effectiveStatus,
        }
      : record;
  const displayStatus = displayRunStatus(effectiveRecord);

  const taskType =
    record.mode === "ci_fix" ? "ci_fix" : (record.triage?.type ?? "untriaged");

  const refreshLabel = (() => {
    if (refreshing) {
      return "Refreshing...";
    }
    return record.status === "running" ? "Refresh (live 5s)" : "Refresh";
  })();

  return (
    <div className="vbg-custom-page">
      <section className="vbg-custom-panel">
        <div className="vbg-custom-detail-header">
          <div className="vbg-custom-detail-top">
            <Link className="vbg-custom-link" href="/">
              ← All runs
            </Link>
            <div className="vbg-custom-detail-actions">
              {confirmingDelete ? (
                <div className="vbg-custom-confirm-group">
                  <span className="vbg-meta">Delete this run?</span>
                  <button
                    className="vbg-custom-danger-btn"
                    disabled={deleting}
                    onClick={handleDeleteClick}
                    type="button"
                  >
                    {deleting ? "Deleting..." : "Confirm delete"}
                  </button>
                  <button
                    className="vbg-custom-action-btn"
                    disabled={deleting}
                    onClick={handleDeleteCancel}
                    type="button"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  className="vbg-custom-danger-btn"
                  onClick={handleDeletePrompt}
                  type="button"
                >
                  Delete run
                </button>
              )}
              <button
                className="vbg-custom-action-btn"
                disabled={refreshing}
                onClick={handleRefreshClick}
                type="button"
              >
                {refreshLabel}
              </button>
            </div>
          </div>

          <div className="vbg-flow">
            <h1 className="vbg-custom-page-title">
              #{record.issueNumber} {record.issueTitle}
            </h1>
            <p className="vbg-custom-page-subtitle">
              <span className="vbg-custom-status">
                <span
                  aria-hidden="true"
                  className={`vbg-custom-dot ${displayStatus.dot}`}
                />
                {displayStatus.label}
              </span>{" "}
              · {record.repo} · {taskType} · stage {effectiveRecord.stage}
              {record.triage
                ? ` · ${record.triage.priority} priority · ${record.triage.complexity} complexity`
                : ""}
            </p>
            <div className="vbg-custom-meta-line vbg-mono">
              <span className="vbg-custom-nowrap">Run {record.id}</span>
              <span className="vbg-custom-nowrap">
                branch {record.branch} → {record.baseBranch}
              </span>
            </div>
          </div>

          <PipelineBar run={effectiveRecord} />
        </div>

        {siblings.length > 1 ? (
          <nav
            aria-label="Run history for this issue"
            className="vbg-custom-run-switcher"
          >
            <span className="vbg-label">Attempts ({siblings.length})</span>
            {siblings.map((sibling, index) => {
              const attemptNum = siblings.length - index;
              const isCurrent = sibling.id === record.id;
              const isLatest = index === 0;
              const suffix = attemptSuffix(isLatest, sibling.status);
              return (
                <Link
                  aria-current={isCurrent ? "page" : undefined}
                  className={
                    isCurrent
                      ? "vbg-custom-run-tab vbg-custom-run-tab-current"
                      : "vbg-custom-run-tab"
                  }
                  href={`/runs/${sibling.id}`}
                  key={sibling.id}
                >
                  Run {attemptNum}
                  {suffix}
                </Link>
              );
            })}
          </nav>
        ) : null}

        <LinkStrip
          previews={status.previews}
          pullRequest={effectivePr}
          record={effectiveRecord}
          runUrl={status.runUrl ?? record.runUrl}
        />
      </section>

      <WorkSummarySection record={effectiveRecord} />
      <SubagentRunsTable
        record={effectiveRecord}
        stationRuns={effectiveRecord.stationRuns ?? []}
      />
      <ChecksSection checks={status.checks} />
      <VisualGallery screenshots={record.screenshots} />

      <section className="vbg-custom-panel">
        <div className="vbg-custom-panel-head">
          <h2 className="vbg-custom-panel-title">Pipeline timeline</h2>
          <span className="vbg-custom-group-count vbg-mono">
            {record.events.length}{" "}
            {record.events.length === 1 ? "event" : "events"}
          </span>
        </div>
        <div className="vbg-table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Stage</th>
                <th scope="col">Event</th>
              </tr>
            </thead>
            <tbody>
              {record.events.map((event) => (
                <tr key={`${event.at}-${event.stage}-${event.detail}`}>
                  <td className="vbg-mono">{formatTimestamp(event.at)}</td>
                  <td className="vbg-mono">{event.stage}</td>
                  <td>{event.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {status.lookupErrors.length > 0 ? (
        <section className="vbg-custom-panel">
          <div className="vbg-custom-panel-body">
            <h2 className="vbg-custom-panel-title">Live lookup notices</h2>
            <p className="vbg-meta">{status.lookupErrors.join(" ")}</p>
          </div>
        </section>
      ) : null}

      <section className="vbg-custom-panel">
        <div className="vbg-custom-panel-body">
          <details className="vbg-custom-raw-details">
            <summary className="vbg-custom-raw-summary">
              Raw run record JSON
            </summary>
            <div className="vbg-custom-disclosure-body">
              <pre className="vbg-custom-code-block vbg-mono">
                {JSON.stringify({ record, status }, null, 2)}
              </pre>
            </div>
          </details>
        </div>
      </section>
    </div>
  );
}
