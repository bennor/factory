import { type NextRequest, NextResponse } from "next/server";
import { getDashboardIdentity } from "../../../../lib/auth.js";
import { loadDashboardRunDetail } from "../../../../lib/runs-data.js";

export async function GET(
  request: NextRequest,
  context: { readonly params: Promise<{ readonly id: string }> }
): Promise<NextResponse> {
  const identity = await getDashboardIdentity(request);
  if (!identity) {
    return NextResponse.json(
      { error: "Vercel Passport authentication required." },
      { headers: { "Cache-Control": "no-store" }, status: 401 }
    );
  }

  const { id } = await context.params;
  const detail = await loadDashboardRunDetail(id);
  if (!detail) {
    return NextResponse.json(
      { error: "Run not found." },
      { headers: { "Cache-Control": "no-store" }, status: 404 }
    );
  }

  return NextResponse.json(detail, {
    headers: { "Cache-Control": "no-store" },
  });
}
