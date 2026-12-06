"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type {
  RunChecks,
  RunPreview,
  RunPullRequest,
  RunRecord,
} from "../../../agent/lib/factory/run-record.js";
import type { RunStatusView } from "../../../agent/lib/factory/run-status.js";
import { MODELS } from "../../../agent/lib/models.js";
import { displayRunStatus } from "../lib/work-items.js";
import { PipelineBar } from "./pipeline-bar.js";
import { SubagentRunsTable } from "./subagent-runs-table.js";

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

/** Deterministic single-paragraph fallback for runs without a Flash 3.8 summary yet. */
function buildFallbackSummary(record: RunRecord): string {
  const parts: string[] = [];
  if (record.triage) {
    parts.push(
      `Triaged as a ${record.triage.type} (${record.triage.priority} priority, ${record.triage.complexity} complexity).`
    );
  }
  if (record.classifier) {
    parts.push(
      `Classifier requested clarification with ${record.classifier.questions.length} ${record.classifier.questions.length === 1 ? "question" : "questions"}.`
    );
  }
  if (record.analysis) {
    parts.push(record.analysis.approach);
  }
  if (record.implementation) {
    parts.push(
      `Implementer pass ${record.implementation.pass} updated ${record.implementation.changes.length} ${record.implementation.changes.length === 1 ? "file" : "files"}.`
    );
  }
  if (record.diffGate) {
    parts.push(
      record.diffGate.passed
        ? `Diff gate passed on ${record.diffGate.headSha.slice(0, 7)} (${record.diffGate.filesChanged} files, ${record.diffGate.linesChanged} lines).`
        : `Diff gate failed: ${record.diffGate.violations.join("; ")}.`
    );
  }
  if (record.review) {
    parts.push(
      `Reviewer verdict: ${record.review.verdict} — ${record.review.summary}`
    );
  }
  if (record.pr) {
    parts.push(`Pull request #${record.pr.number} is ${record.pr.state}.`);
  }
  if (record.error) {
    parts.push(`Stopped (${record.status.replace("_", " ")}): ${record.error}`);
  }
  if (parts.length === 0) {
    return `Run is currently in stage ${record.stage}. Expand any subagent below once it finishes to inspect its detailed output.`;
  }
  return parts.join(" ");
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

function diffGateValue(record: RunRecord): string {
  if (!record.diffGate) {
    return "Pending";
  }
  return record.diffGate.passed ? "Pass" : "Failed";
}

function SummaryMetricsGrid({ record }: { readonly record: RunRecord }) {
  const latestReview = record.review;
  if (!(record.triage || record.diffGate || latestReview)) {
    return null;
  }
  const criteria = latestReview?.criteriaResults ?? [];
  const passedCount = criteria.filter((c) => c.pass).length;
  return (
    <div className="vbg-custom-kpi-grid">
      <div className="vbg-custom-kpi-cell">
        <p className="vbg-custom-kpi-label">Triage</p>
        <p className="vbg-custom-kpi-value">
          {record.triage?.type ?? record.mode}
        </p>
        <p className="vbg-custom-kpi-detail">
          {record.triage
            ? `${record.triage.priority} · ${record.triage.complexity}`
            : "Pending triage"}
        </p>
      </div>
      <div className="vbg-custom-kpi-cell">
        <p className="vbg-custom-kpi-label">Diff gate</p>
        <p className="vbg-custom-kpi-value">{diffGateValue(record)}</p>
        <p className="vbg-custom-kpi-detail vbg-mono">
          {record.diffGate
            ? `${record.diffGate.filesChanged} files · ${record.diffGate.headSha.slice(0, 7)}`
            : `${record.passes} ${record.passes === 1 ? "pass" : "passes"}`}
        </p>
      </div>
      <div className="vbg-custom-kpi-cell">
        <p className="vbg-custom-kpi-label">Review</p>
        <p className="vbg-custom-kpi-value">
          {latestReview?.verdict ?? "Pending"}
        </p>
        <p className="vbg-custom-kpi-detail">
          {record.passes} {record.passes === 1 ? "pass" : "passes"} run
        </p>
      </div>
      <div className="vbg-custom-kpi-cell">
        <p className="vbg-custom-kpi-label">Criteria passed</p>
        <p className="vbg-custom-kpi-value">
          {criteria.length > 0
            ? `${passedCount}/${criteria.length}`
            : "Pending"}
        </p>
        <p className="vbg-custom-kpi-detail">Independent check</p>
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
  const summaryText = record.summary ?? buildFallbackSummary(record);
  const summaryModel = record.summary
    ? (record.summaryModel ?? MODELS.summary)
    : null;
  const blockingFindings = record.review?.blockingFindings ?? [];
  const diffViolations = record.diffGate?.violations ?? [];

  return (
    <section className="vbg-custom-panel">
      <div className="vbg-custom-panel-head">
        <h2 className="vbg-custom-panel-title">Work so far</h2>
        <span className="vbg-custom-group-count vbg-mono">
          {summaryModel
            ? `Summarised by ${summaryModel}`
            : `stage ${record.stage}`}
        </span>
      </div>
      <div className="vbg-custom-panel-body">
        {record.error ? (
          <div className="vbg-custom-attention-box" role="alert">
            <p className="vbg-custom-attention-title">
              {attentionHeading(record.status)}
            </p>
            <p className="vbg-custom-attention-body">{record.error}</p>
          </div>
        ) : null}

        <p className="vbg-custom-summary-text">{summaryText}</p>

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

        <SummaryMetricsGrid record={record} />
      </div>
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
  const [record, setRecord] = useState<RunRecord>(initialRecord);
  const [siblings, setSiblings] =
    useState<readonly RunRecord[]>(initialSiblings);
  const [status, setStatus] = useState<RunStatusView>(initialStatus);
  const [refreshing, setRefreshing] = useState(false);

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
  const effectiveRecord: RunRecord =
    effectivePr && effectivePr !== record.pr
      ? {
          ...record,
          pr: effectivePr,
          status: effectivePr.state === "open" ? record.status : "completed",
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
            <button
              className="vbg-custom-action-btn"
              disabled={refreshing}
              onClick={handleRefreshClick}
              type="button"
            >
              {refreshLabel}
            </button>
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

      {record.screenshots.length > 0 ? (
        <section className="vbg-custom-panel">
          <div className="vbg-custom-panel-head">
            <h2 className="vbg-custom-panel-title">Visual verification</h2>
            <span className="vbg-custom-group-count vbg-mono">
              {record.screenshots.length}{" "}
              {record.screenshots.length === 1 ? "screenshot" : "screenshots"}
            </span>
          </div>
          <div className="vbg-custom-panel-body">
            <div className="vbg-custom-screenshots">
              {record.screenshots.map((shot) => (
                <figure className="vbg-custom-figure" key={shot.url}>
                  <img
                    alt={shot.caption}
                    height={800}
                    src={
                      shot.url.includes(".private.blob.")
                        ? `/api/evidence?url=${encodeURIComponent(shot.url)}`
                        : shot.url
                    }
                    width={1280}
                  />
                  <figcaption className="vbg-caption">
                    <span className="vbg-mono">{shot.route}</span> ·{" "}
                    {shot.caption}
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
      ) : null}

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
          <details>
            <summary className="vbg-custom-disclosure-summary">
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
