import { notFound } from "next/navigation";
import { connection } from "next/server";
import { RunDetailView } from "../../../components/run-detail-view.js";
import { SiteShell } from "../../../components/site-shell.js";
import { dashboardUserLabel, getDashboardIdentity } from "../../../lib/auth.js";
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

  return (
    <SiteShell
      metaPrimary={dashboardUserLabel(identity)}
      metaSecondary={detail.record.repo}
    >
      <RunDetailView
        initialRecord={detail.record}
        initialSiblings={detail.siblingRuns}
        initialStatus={detail.status}
      />
    </SiteShell>
  );
}
