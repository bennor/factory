import { connection } from "next/server";
import { SiteShell } from "../components/site-shell.js";
import { TaskBoard } from "../components/task-board.js";
import { dashboardUserLabel, getDashboardIdentity } from "../lib/auth.js";
import { loadDashboardRuns } from "../lib/runs-data.js";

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
              Access requires an authenticated Vercel Passport session.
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
          <h1 className="vbg-title">Delivery runs</h1>
          <p className="vbg-lede">
            GitHub issues processed into signed draft pull requests, preview
            deployments, and Agent Runs traces.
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
