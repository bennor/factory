import { type NextRequest, NextResponse } from "next/server";
import { getDashboardIdentity } from "../../../lib/auth.js";
import { loadDashboardRuns } from "../../../lib/runs-data.js";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const identity = await getDashboardIdentity(request);
  if (!identity) {
    return NextResponse.json(
      { error: "Vercel Passport authentication required." },
      { headers: { "Cache-Control": "no-store" }, status: 401 }
    );
  }

  const data = await loadDashboardRuns();
  return NextResponse.json(data, {
    headers: { "Cache-Control": "no-store" },
  });
}
