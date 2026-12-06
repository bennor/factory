import { connection } from "next/server";
import { SiteShell } from "../components/site-shell.js";
import { TaskBoard } from "../components/task-board.js";
import { dashboardUserInfo, getDashboardIdentity } from "../lib/auth.js";
import { loadDashboardRuns } from "../lib/runs-data.js";

export default async function HomePage() {
  await connection();
  const identity = await getDashboardIdentity();

  if (!identity) {
    return (
      <SiteShell>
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

  return (
    <SiteShell
      activeNav="runs"
      modeLabel={isMock ? "Mock" : "Live"}
      user={dashboardUserInfo(identity)}
    >
      <TaskBoard
        allowedRepos={allowedRepos}
        initialRuns={runs}
        isMock={isMock}
      />
    </SiteShell>
  );
}
