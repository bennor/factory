import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type {
  RunChecks,
  RunPreview,
  RunPullRequest,
  RunRecord,
} from "../../../../../agent/lib/factory/run-record.js";
import { SiteShell } from "../../../components/site-shell.js";
import { dashboardUserLabel, getDashboardIdentity } from "../../../lib/auth.js";
import { loadDashboardRunDetail } from "../../../lib/runs-data.js";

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
          {record.repo}#{record.issueNumber} ↗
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
            {pullRequest.draft ? "draft" : pullRequest.state}) ↗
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
                {preview.name} ({preview.state}) ↗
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
        <span className="vbg-label">Vercel Agent Run</span>
        {runUrl ? (
          <a
            className="vbg-custom-link"
            href={runUrl}
            rel="noopener noreferrer"
            target="_blank"
          >
            Inspect trace ↗
          </a>
        ) : (
          <span className="vbg-meta vbg-mono">{record.sessionId}</span>
        )}
      </div>
    </div>
  );
}

function ChecksSection({ checks }: { readonly checks: RunChecks | null }) {
  if (!checks || checks.total === 0) {
    return null;
  }
  return (
    <section className="vbg-section vbg-flow">
      <h2 className="vbg-heading-20">
        GitHub checks ({checks.passed} passed, {checks.failed} failed,{" "}
        {checks.pending} pending)
      </h2>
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
                      {check.name} ↗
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
  return (
    <section className="vbg-section vbg-flow">
      <h2 className="vbg-heading-20">Diff gate and review</h2>
      <div className="vbg-stat-strip">
        <div className="vbg-stat">
          <p className="vbg-stat-label">Reviewed commit</p>
          <p className="vbg-stat-value vbg-mono">
            {record.diffGate.headSha.slice(0, 7)}
          </p>
          <p className="vbg-stat-detail">
            {record.diffGate.passed
              ? "Diff gate passed"
              : "Violations detected"}
          </p>
        </div>
        <div className="vbg-stat">
          <p className="vbg-stat-label">Files changed</p>
          <p className="vbg-stat-value vbg-numeric">
            {record.diffGate.filesChanged}
          </p>
          <p className="vbg-stat-detail">
            {record.diffGate.linesChanged} total lines changed
          </p>
        </div>
        <div className="vbg-stat">
          <p className="vbg-stat-label">Reviewer verdict</p>
          <p className="vbg-stat-value">
            {record.review?.verdict ?? "Pending"}
          </p>
          <p className="vbg-stat-detail">
            {record.passes} {record.passes === 1 ? "pass" : "passes"} run
          </p>
        </div>
      </div>
      {record.review?.summary ? (
        <p className="vbg-reading">{record.review.summary}</p>
      ) : null}
      {record.review && record.review.criteriaResults.length > 0 ? (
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
              {record.review.criteriaResults.map((item) => (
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
    </section>
  );
}

export default async function RunDetailPage({
  params,
}: {
  readonly params: Promise<{ readonly id: string }>;
}) {
  await connection();
  const identity = await getDashboardIdentity();

  if (!identity) {
    return (
      <SiteShell metaPrimary="Authentication required">
        <section className="vbg-section">
          <div className="vbg-reading vbg-flow">
            <h1 className="vbg-title">Sign in with Vercel Passport</h1>
            <p className="vbg-lede">
              Access to run records requires an authenticated Vercel Passport
              session.
            </p>
          </div>
        </section>
      </SiteShell>
    );
  }

  const { id } = await params;
  const detail = await loadDashboardRunDetail(id);
  if (!detail) {
    notFound();
  }

  const { record, status } = detail;
  const taskType =
    record.mode === "ci_fix" ? "ci_fix" : (record.triage?.type ?? "untriaged");

  return (
    <SiteShell
      metaPrimary={dashboardUserLabel(identity)}
      metaSecondary={record.repo}
    >
      <section className="vbg-section vbg-flow">
        <p className="vbg-meta">
          <Link className="vbg-custom-link" href="/">
            ← All tasks
          </Link>
        </p>
        <div className="vbg-reading vbg-flow">
          <h1 className="vbg-title">
            #{record.issueNumber} {record.issueTitle}
          </h1>
          <p className="vbg-lede">
            {record.repo} · {taskType}
            {record.triage
              ? ` · ${record.triage.priority} priority · ${record.triage.complexity} complexity`
              : ""}
          </p>
          <p className="vbg-meta vbg-mono">
            Run {record.id} · branch {record.branch} → {record.baseBranch}
          </p>
        </div>

        <LinkStrip
          previews={status.previews}
          pullRequest={status.pullRequest ?? record.pr}
          record={record}
          runUrl={status.runUrl ?? record.runUrl}
        />
      </section>

      <ChecksSection checks={status.checks} />
      <DiffReviewSection record={record} />

      {record.screenshots.length > 0 ? (
        <section className="vbg-section vbg-flow">
          <h2 className="vbg-heading-20">Visual verification</h2>
          <div className="vbg-custom-screenshots">
            {record.screenshots.map((shot) => (
              <figure className="vbg-custom-figure" key={shot.url}>
                <img
                  alt={shot.caption}
                  height={800}
                  src={`/api/evidence?url=${encodeURIComponent(shot.url)}`}
                  width={1280}
                />
                <figcaption className="vbg-caption">
                  <span className="vbg-mono">{shot.route}</span> ·{" "}
                  {shot.caption}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      ) : null}

      <section className="vbg-section vbg-flow">
        <h2 className="vbg-heading-20">Pipeline timeline</h2>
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
                <tr key={`${event.at}-${event.stage}`}>
                  <td className="vbg-mono vbg-numeric">
                    {formatTimestamp(event.at)}
                  </td>
                  <td className="vbg-mono">{event.stage}</td>
                  <td>{event.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {status.lookupErrors.length > 0 ? (
        <section className="vbg-section vbg-flow">
          <h2 className="vbg-heading-16">Live lookup notices</h2>
          <p className="vbg-meta">{status.lookupErrors.join(" ")}</p>
        </section>
      ) : null}

      <section className="vbg-section vbg-flow">
        <details>
          <summary className="vbg-label">Raw run record JSON</summary>
          <pre className="vbg-custom-code-block vbg-mono">
            {JSON.stringify({ record, status }, null, 2)}
          </pre>
        </details>
      </section>
    </SiteShell>
  );
}
