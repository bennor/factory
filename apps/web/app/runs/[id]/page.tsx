import { notFound } from "next/navigation";
import { connection } from "next/server";
import { RunDetailView } from "../../../components/run-detail-view.js";
import { SiteShell } from "../../../components/site-shell.js";
import { dashboardUserInfo, getDashboardIdentity } from "../../../lib/auth.js";
import { loadDashboardRunDetail } from "../../../lib/runs-data.js";

export default async function RunDetailPage({
  params,
}: {
  readonly params: Promise<{ readonly id: string }>;
}) {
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

  return (
    <SiteShell
      activeNav="runs"
      breadcrumb={`${detail.record.repo}#${detail.record.issueNumber}`}
      modeLabel={detail.isMock ? "Mock" : "Live"}
      user={dashboardUserInfo(identity)}
    >
      <RunDetailView
        initialRecord={detail.record}
        initialSiblings={detail.siblingRuns}
        initialStatus={detail.status}
      />
    </SiteShell>
  );
}
