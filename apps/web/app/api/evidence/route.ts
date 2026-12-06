import { get } from "@vercel/blob";
import { type NextRequest, NextResponse } from "next/server";
import { getDashboardIdentity } from "../../../lib/auth.js";

const EVIDENCE_PATH_PATTERN = /^\/?evidence\/[A-Za-z0-9._/-]+\.png$/;
const LEADING_SLASHES = /^\/+/;

/**
 * Authenticated proxy for private Vercel Blob screenshots so reviewer evidence
 * renders inline inside the Passport-protected dashboard without making the
 * Blob store public.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const identity = await getDashboardIdentity(request);
  if (!identity) {
    return NextResponse.json(
      { error: "Vercel Passport authentication required." },
      { headers: { "Cache-Control": "no-store" }, status: 401 }
    );
  }

  const target = request.nextUrl.searchParams.get("url");
  if (!target) {
    return NextResponse.json(
      { error: "Missing url parameter." },
      { status: 400 }
    );
  }

  let pathname: string;
  try {
    const parsed = new URL(target);
    if (
      parsed.protocol !== "https:" ||
      !parsed.hostname.endsWith(".blob.vercel-storage.com")
    ) {
      return NextResponse.json(
        { error: "Invalid evidence host." },
        { status: 400 }
      );
    }
    pathname = parsed.pathname.replace(LEADING_SLASHES, "");
  } catch {
    return NextResponse.json(
      { error: "Invalid evidence URL." },
      { status: 400 }
    );
  }

  if (!EVIDENCE_PATH_PATTERN.test(pathname) || pathname.includes("..")) {
    return NextResponse.json(
      { error: "Invalid evidence path." },
      { status: 400 }
    );
  }

  try {
    const result = await get(target, { access: "private" });
    if (!result?.stream) {
      return NextResponse.json(
        { error: "Screenshot not found." },
        { status: 404 }
      );
    }
    const bytes = await new Response(result.stream).arrayBuffer();
    return new NextResponse(bytes, {
      headers: {
        "Cache-Control": "private, max-age=300",
        "Content-Type": "image/png",
      },
      status: 200,
    });
  } catch {
    return NextResponse.json(
      { error: "Failed to load screenshot." },
      { status: 502 }
    );
  }
}
