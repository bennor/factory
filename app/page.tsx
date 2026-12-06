import { connection } from "next/server";
import { SiteShell } from "./_components/site-shell.js";
import { TaskBoard } from "./_components/task-board.js";
import { dashboardUserLabel, getDashboardIdentity } from "./_lib/auth.js";
import { loadDashboardRuns } from "./_lib/runs-data.js";

export default async function HomePage() {
  await connection();
  const identity = await getDashboardIdentity();

  if (!identity) {
    return (
      <SiteShell metaPrimary="Authentication required">
        <section className="vbg-section">
          <div className="vbg-reading vbg-flow">
            <h1 className="vbg-title">Sign in with Vercel Passport</h1>
            <p className="vbg-lede">
              Access to the software factory dashboard requires an authenticated
              Vercel Passport session.
            </p>
          </div>
        </section>
      </SiteShell>
    );
  }

  const { allowedRepos, isMock, runs } = await loadDashboardRuns();

  return (
    <SiteShell
      metaPrimary={dashboardUserLabel(identity)}
      metaSecondary={isMock ? "Mock data" : "Live runs"}
    >
      <section className="vbg-opening">
        <div className="vbg-reading vbg-flow">
          <h1 className="vbg-title">Software factory</h1>
          <p className="vbg-lede">
            Automated delivery runs from GitHub issue to signed draft pull
            request, preview deployment, and Agent Runs trace.
          </p>
        </div>
      </section>
      <TaskBoard
        allowedRepos={allowedRepos}
        initialRuns={runs}
        isMock={isMock}
      />
    </SiteShell>
  );
}
