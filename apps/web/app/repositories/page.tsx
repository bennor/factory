import { connection } from "next/server";
import { SiteShell } from "../../components/site-shell.js";
import { dashboardUserInfo, getDashboardIdentity } from "../../lib/auth.js";
import { loadDashboardRuns } from "../../lib/runs-data.js";
import { groupRunsByIssue, isCompletedRun } from "../../lib/work-items.js";

function formatShortTime(iso: string | null): string {
  if (!iso) {
    return "No runs yet";
  }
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
  });
}

export default async function RepositoriesPage() {
  await connection();
  const identity = await getDashboardIdentity();

  if (!identity) {
    return (
      <SiteShell activeNav="repositories">
        <section className="vbg-custom-panel">
          <div className="vbg-custom-panel-body vbg-reading">
            <h1 className="vbg-custom-page-title">
              Sign in with Vercel Passport
            </h1>
            <p className="vbg-custom-page-subtitle">
              Access requires an authenticated Vercel Passport session.
            </p>
          </div>
        </section>
      </SiteShell>
    );
  }

  const { allowedRepos, isMock, runs } = await loadDashboardRuns();
  const workItems = groupRunsByIssue(runs);

  const rows = allowedRepos.map((repo) => {
    const repoItems = workItems.filter((item) => item.repo === repo);
    const repoRuns = runs.filter((run) => run.repo === repo);
    const active = repoItems.filter((item) => item.active).length;
    const awaiting = repoItems.filter(
      (item) =>
        !isCompletedRun(item.latest) &&
        (item.latest.status === "awaiting_review" ||
          item.latest.status === "needs_clarification")
    ).length;
    const latestAt = repoRuns[0]?.updatedAt ?? null;
    return {
      active,
      awaiting,
      issues: repoItems.length,
      latestAt,
      repo,
      runs: repoRuns.length,
    };
  });

  return (
    <SiteShell
      activeNav="repositories"
      modeLabel={isMock ? "Mock" : "Live"}
      user={dashboardUserInfo(identity)}
    >
      <div className="vbg-custom-page">
        <section className="vbg-custom-header-bar">
          <div className="vbg-custom-header-copy">
            <h1 className="vbg-custom-page-title">Allowlisted repositories</h1>
            <p className="vbg-custom-page-subtitle">
              Repositories explicitly permitted in{" "}
              <code className="vbg-mono">FACTORY_REPOS</code>. Inbound webhooks
              outside this allowlist fail closed before dispatching.
            </p>
          </div>
        </section>

        <section className="vbg-custom-panel">
          <div className="vbg-custom-panel-head">
            <h2 className="vbg-custom-panel-title">
              Configured repositories ({rows.length})
            </h2>
            <span className="vbg-custom-group-count vbg-mono">
              Trigger label: factory
            </span>
          </div>
          <div className="vbg-table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Repository</th>
                  <th className="vbg-numeric" scope="col">
                    Issues
                  </th>
                  <th className="vbg-numeric" scope="col">
                    Active
                  </th>
                  <th className="vbg-numeric" scope="col">
                    Awaiting review
                  </th>
                  <th className="vbg-numeric" scope="col">
                    Total runs
                  </th>
                  <th scope="col">Last activity</th>
                  <th scope="col">GitHub</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.repo}>
                    <td className="vbg-mono">
                      <a
                        className="vbg-custom-link"
                        href={`https://github.com/${row.repo}`}
                        rel="noopener noreferrer"
                        target="_blank"
                      >
                        {row.repo} ↗
                      </a>
                    </td>
                    <td className="vbg-mono vbg-numeric">{row.issues}</td>
                    <td className="vbg-mono vbg-numeric">{row.active}</td>
                    <td className="vbg-mono vbg-numeric">{row.awaiting}</td>
                    <td className="vbg-mono vbg-numeric">{row.runs}</td>
                    <td className="vbg-mono">
                      {formatShortTime(row.latestAt)}
                    </td>
                    <td>
                      <div className="vbg-custom-links">
                        <a
                          className="vbg-custom-link"
                          href={`https://github.com/${row.repo}/issues`}
                          rel="noopener noreferrer"
                          target="_blank"
                        >
                          Issues ↗
                        </a>
                        <a
                          className="vbg-custom-link"
                          href={`https://github.com/${row.repo}/pulls`}
                          rel="noopener noreferrer"
                          target="_blank"
                        >
                          PRs ↗
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </SiteShell>
  );
}
