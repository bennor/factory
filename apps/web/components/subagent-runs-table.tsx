"use client";

import { type MouseEvent, useCallback, useState } from "react";
import {
  type RunImplementationInfo,
  type RunPassReview,
  type RunRecord,
  type RunStationEntry,
  sortStationRuns,
} from "../../../agent/lib/factory/run-record.js";
import { MODELS } from "../../../agent/lib/models.js";

function formatDuration(
  startedAt: string,
  completedAt: string | null,
  inferred: boolean
): string {
  const start = Date.parse(startedAt);
  const end = completedAt ? Date.parse(completedAt) : Date.now();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) {
    return "";
  }
  const seconds = Math.round((end - start) / 1000);
  const formatted =
    seconds < 60
      ? `${seconds}s`
      : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  return inferred ? `~${formatted}` : formatted;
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

function implementationForPass(
  record: RunRecord,
  pass: number
): RunImplementationInfo | null {
  const fromHistory = record.passImplementations?.find((i) => i.pass === pass);
  if (fromHistory) {
    return fromHistory;
  }
  if (record.implementation && record.implementation.pass === pass) {
    return record.implementation;
  }
  return null;
}

function reviewForPass(record: RunRecord, pass: number): RunPassReview | null {
  const fromHistory = record.passReviews?.find((r) => r.pass === pass);
  if (fromHistory) {
    return fromHistory;
  }
  if (record.review && pass === Math.max(1, record.passes)) {
    return {
      ...record.review,
      headSha: record.diffGate?.headSha ?? "",
      pass,
    };
  }
  return null;
}

function hasStationDetail(
  record: RunRecord,
  station: string,
  occurrence: number
): boolean {
  switch (station) {
    case "classifier":
      return Boolean(record.classifier);
    case "researcher":
      return Boolean(record.research);
    case "analyst":
      return Boolean(record.analysis);
    case "implementer":
      return Boolean(implementationForPass(record, occurrence));
    case "reviewer":
      return Boolean(reviewForPass(record, occurrence));
    default:
      return false;
  }
}

function ClassifierDetail({ record }: { readonly record: RunRecord }) {
  const { classifier } = record;
  if (!classifier) {
    return null;
  }
  return (
    <div className="vbg-custom-drawer-content vbg-flow">
      <p className="vbg-reading">{classifier.summary}</p>
      {classifier.questions.length > 0 ? (
        <ol className="vbg-custom-ordered">
          {classifier.questions.map((q) => (
            <li key={q}>{q}</li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

function ResearcherDetail({ record }: { readonly record: RunRecord }) {
  const { research } = record;
  if (!research) {
    return null;
  }
  return (
    <div className="vbg-custom-drawer-content vbg-flow">
      <p className="vbg-reading">{research.summary}</p>
      {research.findings.length > 0 ? (
        <div className="vbg-table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Finding</th>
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
      ) : null}
    </div>
  );
}

function AnalystDetail({ record }: { readonly record: RunRecord }) {
  const { analysis } = record;
  if (!analysis) {
    return null;
  }
  return (
    <div className="vbg-custom-drawer-content vbg-flow">
      <p className="vbg-reading">{analysis.approach}</p>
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
            {analysis.affectedSurface.join(" · ")}
          </p>
        </div>
      ) : null}
      {analysis.acceptanceCriteria.length > 0 ? (
        <div className="vbg-flow">
          <h3 className="vbg-heading-16">Acceptance criteria</h3>
          <ol className="vbg-custom-ordered">
            {analysis.acceptanceCriteria.map((criterion) => (
              <li key={criterion}>{criterion}</li>
            ))}
          </ol>
        </div>
      ) : null}
    </div>
  );
}

function ImplementerDetail({
  impl,
}: {
  readonly impl: RunImplementationInfo | null;
}) {
  if (!impl) {
    return null;
  }
  return (
    <div className="vbg-custom-drawer-content vbg-flow">
      <p className="vbg-meta">
        Pass {impl.pass} · {impl.changes.length}{" "}
        {impl.changes.length === 1 ? "file changed" : "files changed"} ·{" "}
        {impl.pushed ? "Pushed signed commit" : "Not pushed"}
      </p>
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
                <tr key={item.path}>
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
                <tr key={item.command}>
                  <td className="vbg-mono">{item.command}</td>
                  <td>{item.result}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

function ReviewerDetail({ review }: { readonly review: RunPassReview | null }) {
  if (!review) {
    return null;
  }
  const passed = review.criteriaResults.filter((c) => c.pass).length;
  return (
    <div className="vbg-custom-drawer-content vbg-flow">
      <p className="vbg-meta vbg-mono">
        Verdict: {review.verdict}
        {review.reviewedSha
          ? ` · commit ${review.reviewedSha.slice(0, 7)}`
          : ""}
        {review.criteriaResults.length > 0
          ? ` · ${passed}/${review.criteriaResults.length} criteria passed`
          : ""}
      </p>
      <p className="vbg-reading">{review.summary}</p>
      {review.blockingFindings.length > 0 ? (
        <div className="vbg-flow">
          <h3 className="vbg-heading-16">Blocking findings</h3>
          <ul className="vbg-custom-ordered">
            {review.blockingFindings.map((finding) => (
              <li key={finding}>{finding}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {review.criteriaResults.length > 0 ? (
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
              {review.criteriaResults.map((item) => (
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
  );
}

function StationDetailPanel({
  occurrence,
  record,
  station,
}: {
  readonly occurrence: number;
  readonly record: RunRecord;
  readonly station: string;
}) {
  switch (station) {
    case "classifier":
      return <ClassifierDetail record={record} />;
    case "researcher":
      return <ResearcherDetail record={record} />;
    case "analyst":
      return <AnalystDetail record={record} />;
    case "implementer":
      return (
        <ImplementerDetail impl={implementationForPass(record, occurrence)} />
      );
    case "reviewer":
      return <ReviewerDetail review={reviewForPass(record, occurrence)} />;
    default:
      return null;
  }
}

interface ResolvedStationRow {
  readonly completedAt: string | null;
  readonly detailAvailable: boolean;
  readonly entry: RunStationEntry;
  readonly inferred: boolean;
  readonly isCompleted: boolean;
  readonly model: string;
  readonly multi: boolean;
  readonly occurrence: number;
}

function buildStationRows(
  record: RunRecord,
  stationRuns: readonly RunStationEntry[]
): readonly ResolvedStationRow[] {
  const ordered = sortStationRuns(stationRuns);
  const totals = new Map<string, number>();
  for (const entry of ordered) {
    totals.set(entry.station, (totals.get(entry.station) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  return ordered.map((entry, index) => {
    const occurrence = (seen.get(entry.station) ?? 0) + 1;
    seen.set(entry.station, occurrence);
    const nextEntry = ordered[index + 1];
    // Stations execute strictly sequentially inside the workflow: if a later
    // subagent has started or the run itself finished, this subagent has
    // already completed even if an older deploy missed its completion time.
    const isCompleted =
      entry.status === "completed" ||
      nextEntry !== undefined ||
      record.status !== "running";
    const inferredCompletion =
      !entry.completedAt && isCompleted
        ? (nextEntry?.startedAt ?? record.completedAt)
        : null;
    return {
      completedAt: entry.completedAt ?? inferredCompletion,
      detailAvailable: hasStationDetail(record, entry.station, occurrence),
      entry,
      inferred: !entry.completedAt && Boolean(inferredCompletion),
      isCompleted,
      model: modelForStation(entry.station, entry.model),
      multi: (totals.get(entry.station) ?? 0) > 1,
      occurrence,
    };
  });
}

function SubagentRow({
  isExpanded,
  onToggle,
  record,
  row,
}: {
  readonly isExpanded: boolean;
  readonly onToggle: (event: MouseEvent<HTMLButtonElement>) => void;
  readonly record: RunRecord;
  readonly row: ResolvedStationRow;
}) {
  const { entry } = row;
  return (
    <>
      <tr>
        <td className="vbg-mono">
          {entry.station}
          {row.multi ? (
            <span className="vbg-meta"> · pass {row.occurrence}</span>
          ) : null}
        </td>
        <td className="vbg-mono">{row.model}</td>
        <td>
          <span className="vbg-custom-status">
            <span
              aria-hidden="true"
              className={`vbg-custom-dot ${row.isCompleted ? "vbg-custom-dot-success" : "vbg-custom-dot-active"}`}
            />
            {row.isCompleted ? "Completed" : "Running"}
          </span>
        </td>
        <td className="vbg-mono vbg-numeric">
          {formatDuration(entry.startedAt, row.completedAt, row.inferred)}
        </td>
        <td>
          {row.detailAvailable ? (
            <button
              aria-expanded={isExpanded}
              className="vbg-custom-row-toggle"
              data-session-id={entry.sessionId}
              onClick={onToggle}
              type="button"
            >
              {isExpanded ? "▾ Hide details" : "▸ Show details"}
            </button>
          ) : (
            <span className="vbg-meta">
              {row.isCompleted ? "No output captured" : "In progress"}
            </span>
          )}
        </td>
        <td>
          {entry.runUrl ? (
            <a
              className="vbg-custom-link"
              href={entry.runUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              {row.isCompleted
                ? "Inspect subagent run\u00A0↗"
                : "Open subagent run\u00A0↗"}
            </a>
          ) : (
            <span className="vbg-meta vbg-mono">{entry.sessionId}</span>
          )}
        </td>
      </tr>
      {isExpanded ? (
        <tr className="vbg-custom-subagent-expand-row">
          <td colSpan={6}>
            <StationDetailPanel
              occurrence={row.occurrence}
              record={record}
              station={entry.station}
            />
          </td>
        </tr>
      ) : null}
    </>
  );
}

export function SubagentRunsTable({
  record,
  stationRuns,
}: {
  readonly record: RunRecord;
  readonly stationRuns: readonly RunStationEntry[];
}) {
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );

  const handleToggle = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const { sessionId } = event.currentTarget.dataset;
    if (!sessionId) {
      return;
    }
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(sessionId)) {
        next.delete(sessionId);
      } else {
        next.add(sessionId);
      }
      return next;
    });
  }, []);

  if (stationRuns.length === 0) {
    return null;
  }

  const rows = buildStationRows(record, stationRuns);

  return (
    <section className="vbg-custom-panel">
      <div className="vbg-custom-panel-head">
        <h2 className="vbg-custom-panel-title">Subagent runs</h2>
        <span className="vbg-custom-group-count vbg-mono">
          {rows.length} {rows.length === 1 ? "subagent" : "subagents"}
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
              <th scope="col">Output</th>
              <th scope="col">Subagent run</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <SubagentRow
                isExpanded={
                  row.detailAvailable && expandedIds.has(row.entry.sessionId)
                }
                key={row.entry.sessionId}
                onToggle={handleToggle}
                record={record}
                row={row}
              />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
