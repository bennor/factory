"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  type RunChecks,
  type RunPreview,
  type RunPullRequest,
  type RunRecord,
  type RunStationEntry,
  sortStationRuns,
} from "../../../agent/lib/factory/run-record.js";
import type { RunStatusView } from "../../../agent/lib/factory/run-status.js";
import { MODELS } from "../../../agent/lib/models.js";
import { displayRunStatus } from "../lib/work-items.js";
import { PipelineBar } from "./pipeline-bar.js";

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

function formatDuration(startedAt: string, completedAt: string | null): string {
  const start = Date.parse(startedAt);
  const end = completedAt ? Date.parse(completedAt) : Date.now();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) {
    return "";
  }
  const seconds = Math.round((end - start) / 1000);
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return `${mins}m ${rem}s`;
}

function attemptSuffix(isLatest: boolean, status: RunRecord["status"]): string {
  if (!isLatest) {
    return "";
  }
  return status === "running" ? " (Active · Latest)" : " (Latest)";
}

function modelForStation(station: string, explicit?: string): string {
  if (explicit) {
    return explicit;
  }
  if (station in MODELS) {
    return MODELS[station as keyof typeof MODELS];
  }
  return "";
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
            PR #{pullRequest.number} (
            {pullRequest.draft ? "draft" : pullRequest.state}){"\u00A0↗"}
          </a>
        ) : (
          <span className="vbg-meta">Not opened</span>
        )}
      </div>
      <div className="vbg-custom-link-item">
        <span className="vbg-label">Preview deployment</span>
        {previews.length > 0 ? (
          previews.map((preview) =>
            preview.url ? (
              <a
                className="vbg-custom-link"
                href={preview.url}
                key={preview.name}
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
          )
        ) : (
          <span className="vbg-meta">No preview reported yet</span>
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
              ? "Open root trace (populates on finish)\u00A0↗"
              : "Inspect root trace\u00A0↗"}
          </a>
        ) : (
          <span className="vbg-meta vbg-mono">{record.sessionId}</span>
        )}
        <span className="vbg-custom-subline vbg-mono">{rootModel}</span>
      </div>
    </div>
  );
}

function SubagentRunsSection({
  stationRuns,
}: {
  readonly stationRuns: readonly RunStationEntry[];
}) {
  if (stationRuns.length === 0) {
    return null;
  }
  const ordered = sortStationRuns(stationRuns);
  return (
    <section className="vbg-custom-panel">
      <div className="vbg-custom-panel-head">
        <h2 className="vbg-custom-panel-title">Subagent runs</h2>
        <span className="vbg-custom-group-count vbg-mono">
          {ordered.length} {ordered.length === 1 ? "subagent" : "subagents"}
        </span>
      </div>
      <div className="vbg-table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Subagent</th>
              <th scope="col">Model</th>
              <th scope="col">Status</th>
              <th className="vbg-numeric" scope="col">
                Duration
              </th>
              <th scope="col">Subagent run</th>
            </tr>
          </thead>
          <tbody>
            {ordered.map((entry) => {
              const model = modelForStation(entry.station, entry.model);
              return (
                <tr key={entry.sessionId}>
                  <td className="vbg-mono">{entry.station}</td>
                  <td className="vbg-mono">{model}</td>
                  <td>
                    <span className="vbg-custom-status">
                      <span
                        aria-hidden="true"
                        className={`vbg-custom-dot ${entry.status === "completed" ? "vbg-custom-dot-success" : "vbg-custom-dot-active"}`}
                      />
                      {entry.status === "completed" ? "Completed" : "Running"}
                    </span>
                  </td>
                  <td className="vbg-mono vbg-numeric">
                    {formatDuration(entry.startedAt, entry.completedAt)}
                  </td>
                  <td>
                    {entry.runUrl ? (
                      <a
                        className="vbg-custom-link"
                        href={entry.runUrl}
                        rel="noopener noreferrer"
                        target="_blank"
                      >
                        {entry.status === "completed"
                          ? "Inspect subagent run\u00A0↗"
                          : "Open subagent run\u00A0↗"}
                      </a>
                    ) : (
                      <span className="vbg-meta vbg-mono">
                        {entry.sessionId}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function TriageClassifierSection({ record }: { readonly record: RunRecord }) {
  const { classifier, triage } = record;
  if (!(triage || classifier)) {
    return null;
  }
  const triageModel = triage?.model ?? MODELS.decision;
  const classifierModel = classifier?.model ?? MODELS.classifier;

  return (
    <section className="vbg-custom-panel">
      <div className="vbg-custom-panel-head">
        <h2 className="vbg-custom-panel-title">Triage and classification</h2>
        <span className="vbg-custom-group-count vbg-mono">
          {triageModel}
          {classifier ? ` · classifier ${classifierModel}` : ""}
        </span>
      </div>
      <div className="vbg-custom-panel-body">
        {triage ? (
          <div className="vbg-custom-kpi-grid">
            <div className="vbg-custom-kpi-cell">
              <p className="vbg-custom-kpi-label">Type</p>
              <p className="vbg-custom-kpi-value">{triage.type}</p>
              <p className="vbg-custom-kpi-detail">Lane: {triage.lane}</p>
            </div>
            <div className="vbg-custom-kpi-cell">
              <p className="vbg-custom-kpi-label">Priority</p>
              <p className="vbg-custom-kpi-value">{triage.priority}</p>
              <p className="vbg-custom-kpi-detail">From issue impact</p>
            </div>
            <div className="vbg-custom-kpi-cell">
              <p className="vbg-custom-kpi-label">Complexity</p>
              <p className="vbg-custom-kpi-value">{triage.complexity}</p>
              <p className="vbg-custom-kpi-detail">Estimated scope</p>
            </div>
            <div className="vbg-custom-kpi-cell">
              <p className="vbg-custom-kpi-label">Labels</p>
              <p className="vbg-custom-kpi-value">
                {triage.appliedLabels.length}
              </p>
              <p className="vbg-custom-kpi-detail vbg-mono">
                {triage.appliedLabels.length > 0
                  ? triage.appliedLabels.join(", ")
                  : "None applied"}
              </p>
            </div>
          </div>
        ) : null}

        {classifier ? (
          <div className="vbg-flow">
            <p className="vbg-reading">{classifier.summary}</p>
            {classifier.questions.length > 0 ? (
              <details className="vbg-custom-disclosure" open>
                <summary className="vbg-custom-disclosure-summary">
                  Clarifying questions ({classifier.questions.length})
                </summary>
                <div className="vbg-custom-disclosure-body">
                  <ol className="vbg-custom-ordered">
                    {classifier.questions.map((question) => (
                      <li key={question}>{question}</li>
                    ))}
                  </ol>
                </div>
              </details>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function ResearchSection({ record }: { readonly record: RunRecord }) {
  const { research } = record;
  if (!research) {
    return null;
  }
  const model = research.model ?? MODELS.researcher;
  return (
    <section className="vbg-custom-panel">
      <div className="vbg-custom-panel-head">
        <h2 className="vbg-custom-panel-title">Research</h2>
        <span className="vbg-custom-group-count vbg-mono">
          {model} · {research.findings.length}{" "}
          {research.findings.length === 1 ? "finding" : "findings"}
        </span>
      </div>
      <div className="vbg-custom-panel-body">
        <p className="vbg-reading">{research.summary}</p>
        {research.findings.length > 0 ? (
          <details className="vbg-custom-disclosure">
            <summary className="vbg-custom-disclosure-summary">
              Show research findings ({research.findings.length})
            </summary>
            <div className="vbg-custom-disclosure-body">
              <div className="vbg-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Claim</th>
                      <th scope="col">Confidence</th>
                      <th scope="col">Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {research.findings.map((finding) => (
                      <tr key={finding.claim}>
                        <td>{finding.claim}</td>
                        <td className="vbg-mono">{finding.confidence}</td>
                        <td>{finding.notes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </details>
        ) : null}
      </div>
    </section>
  );
}

function AnalysisSection({ record }: { readonly record: RunRecord }) {
  const { analysis } = record;
  if (!analysis) {
    return null;
  }
  const model = analysis.model ?? MODELS.analyst;
  const summaryStats = [
    model,
    `${analysis.plan.length} ${analysis.plan.length === 1 ? "step" : "steps"}`,
    `${analysis.acceptanceCriteria.length} ${analysis.acceptanceCriteria.length === 1 ? "criterion" : "criteria"}`,
    analysis.affectedSurface.length > 0
      ? `${analysis.affectedSurface.length} ${analysis.affectedSurface.length === 1 ? "file" : "files"}`
      : null,
  ].filter(Boolean);

  return (
    <section className="vbg-custom-panel">
      <div className="vbg-custom-panel-head">
        <h2 className="vbg-custom-panel-title">Analysis and plan</h2>
        <span className="vbg-custom-group-count vbg-mono">
          {summaryStats.join(" · ")}
        </span>
      </div>
      <div className="vbg-custom-panel-body">
        <p className="vbg-reading">{analysis.approach}</p>
        <details className="vbg-custom-disclosure">
          <summary className="vbg-custom-disclosure-summary">
            Show full plan and acceptance criteria
          </summary>
          <div className="vbg-custom-disclosure-body">
            {analysis.plan.length > 0 ? (
              <div className="vbg-flow">
                <h3 className="vbg-heading-16">Implementation plan</h3>
                <ol className="vbg-custom-ordered">
                  {analysis.plan.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </div>
            ) : null}
            {analysis.affectedSurface.length > 0 ? (
              <div className="vbg-flow">
                <h3 className="vbg-heading-16">Affected files</h3>
                <p className="vbg-meta vbg-mono">
                  {analysis.affectedSurface.join(", ")}
                </p>
              </div>
            ) : null}
            {analysis.acceptanceCriteria.length > 0 ? (
              <div className="vbg-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Acceptance criterion</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analysis.acceptanceCriteria.map((criterion) => (
                      <tr key={criterion}>
                        <td>{criterion}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        </details>
      </div>
    </section>
  );
}

function ImplementationSection({ record }: { readonly record: RunRecord }) {
  const impl = record.implementation;
  if (!impl) {
    return null;
  }
  const model = impl.model ?? MODELS.implementer;
  return (
    <section className="vbg-custom-panel">
      <div className="vbg-custom-panel-head">
        <h2 className="vbg-custom-panel-title">
          Implementation (pass {impl.pass})
        </h2>
        <span className="vbg-custom-group-count vbg-mono">
          {model} · {impl.changes.length}{" "}
          {impl.changes.length === 1 ? "file" : "files"}
        </span>
      </div>
      {impl.changes.length > 0 ? (
        <div className="vbg-table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">File</th>
                <th scope="col">Change</th>
              </tr>
            </thead>
            <tbody>
              {impl.changes.map((item) => (
                <tr key={`${item.path}-${item.change}`}>
                  <td className="vbg-mono">{item.path}</td>
                  <td>{item.change}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {impl.verification.length > 0 ? (
        <div className="vbg-table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Verification command</th>
                <th scope="col">Result</th>
              </tr>
            </thead>
            <tbody>
              {impl.verification.map((item) => (
                <tr key={`${item.command}-${item.result}`}>
                  <td className="vbg-mono">{item.command}</td>
                  <td>{item.result}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}

function ChecksSection({ checks }: { readonly checks: RunChecks | null }) {
  if (!checks || checks.total === 0) {
    return null;
  }
  return (
    <section className="vbg-custom-panel">
      <div className="vbg-custom-panel-head">
        <h2 className="vbg-custom-panel-title">GitHub checks</h2>
        <span className="vbg-custom-group-count vbg-mono">
          {checks.passed} passed · {checks.failed} failed · {checks.pending}{" "}
          pending
        </span>
      </div>
      <div className="vbg-table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Check</th>
              <th scope="col">Outcome</th>
              <th scope="col">Detail</th>
            </tr>
          </thead>
          <tbody>
            {checks.items.map((check) => (
              <tr key={check.name}>
                <td>
                  {check.url ? (
                    <a
                      className="vbg-custom-link"
                      href={check.url}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      {check.name}
                      {"\u00A0↗"}
                    </a>
                  ) : (
                    check.name
                  )}
                </td>
                <td>{check.outcome}</td>
                <td>{check.note ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function DiffReviewSection({ record }: { readonly record: RunRecord }) {
  if (!record.diffGate) {
    return null;
  }
  const criteria = record.review?.criteriaResults ?? [];
  const passedCount = criteria.filter((item) => item.pass).length;
  const findings = record.review?.blockingFindings ?? [];
  const { violations } = record.diffGate;
  const hasDetail = criteria.length > 0 || violations.length > 0;
  const reviewModel = record.review?.model ?? MODELS.reviewer;

  return (
    <section className="vbg-custom-panel">
      <div className="vbg-custom-panel-head">
        <h2 className="vbg-custom-panel-title">Diff gate and review</h2>
        <span className="vbg-custom-group-count vbg-mono">
          {reviewModel}
          {criteria.length > 0
            ? ` · ${passedCount} of ${criteria.length} criteria passed`
            : ""}
        </span>
      </div>
      <div className="vbg-custom-panel-body">
        <div className="vbg-custom-kpi-grid">
          <div className="vbg-custom-kpi-cell">
            <p className="vbg-custom-kpi-label">Reviewed commit</p>
            <p className="vbg-custom-kpi-value vbg-mono">
              {record.diffGate.headSha.slice(0, 7)}
            </p>
            <p className="vbg-custom-kpi-detail">
              {record.diffGate.passed
                ? "Diff gate passed"
                : "Violations detected"}
            </p>
          </div>
          <div className="vbg-custom-kpi-cell">
            <p className="vbg-custom-kpi-label">Files changed</p>
            <p className="vbg-custom-kpi-value">
              {record.diffGate.filesChanged}
            </p>
            <p className="vbg-custom-kpi-detail">
              {record.diffGate.linesChanged} total lines changed
            </p>
          </div>
          <div className="vbg-custom-kpi-cell">
            <p className="vbg-custom-kpi-label">Reviewer verdict</p>
            <p className="vbg-custom-kpi-value">
              {record.review?.verdict ?? "Pending"}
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
        {record.review?.summary ? (
          <p className="vbg-reading">{record.review.summary}</p>
        ) : null}
        {findings.length > 0 ? (
          <div className="vbg-flow">
            <h3 className="vbg-heading-16">Blocking findings</h3>
            <ul className="vbg-custom-ordered">
              {findings.map((finding) => (
                <li key={finding}>{finding}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {hasDetail ? (
          <details className="vbg-custom-disclosure">
            <summary className="vbg-custom-disclosure-summary">
              Show review criteria evidence
              {criteria.length > 0
                ? ` (${passedCount}/${criteria.length} passed)`
                : ""}
            </summary>
            <div className="vbg-custom-disclosure-body">
              {violations.length > 0 ? (
                <div className="vbg-flow">
                  <h3 className="vbg-heading-16">Diff gate violations</h3>
                  <ul className="vbg-custom-ordered">
                    {violations.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {criteria.length > 0 ? (
                <div className="vbg-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Acceptance criterion</th>
                        <th scope="col">Result</th>
                        <th scope="col">Evidence</th>
                      </tr>
                    </thead>
                    <tbody>
                      {criteria.map((item) => (
                        <tr key={item.criterion}>
                          <td>{item.criterion}</td>
                          <td>{item.pass ? "Pass" : "Fail"}</td>
                          <td>{item.evidence}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          </details>
        ) : null}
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

          <PipelineBar run={record} />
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
          pullRequest={status.pullRequest ?? record.pr}
          record={record}
          runUrl={status.runUrl ?? record.runUrl}
        />
      </section>

      <SubagentRunsSection stationRuns={record.stationRuns ?? []} />
      <TriageClassifierSection record={record} />
      <ResearchSection record={record} />
      <AnalysisSection record={record} />
      <ImplementationSection record={record} />
      <ChecksSection checks={status.checks} />
      <DiffReviewSection record={record} />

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
