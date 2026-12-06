import { type NextRequest, NextResponse } from "next/server";
import { isSafeRunId } from "../../../../../../agent/lib/factory/run-record.js";
import { deleteRun } from "../../../../../../agent/lib/factory/run-store.js";
import { getDashboardIdentity } from "../../../../lib/auth.js";
import {
  isMockDataMode,
  loadDashboardRunDetail,
} from "../../../../lib/runs-data.js";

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

export async function DELETE(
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
  if (!isSafeRunId(id)) {
    return NextResponse.json(
      { error: "Invalid run id." },
      { headers: { "Cache-Control": "no-store" }, status: 400 }
    );
  }

  if (isMockDataMode()) {
    return NextResponse.json(
      { deleted: true, id },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  await deleteRun(id);
  return NextResponse.json(
    { deleted: true, id },
    { headers: { "Cache-Control": "no-store" } }
  );
}
