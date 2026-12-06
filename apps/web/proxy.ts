import { type NextRequest, NextResponse } from "next/server";
import { getDashboardIdentity } from "./lib/auth.js";

/**
 * Gates every dashboard page and API endpoint behind Vercel Passport.
 *
 * Agent routes (`/eve/*` and `/_eve_internal/*`) are handled by the `eve`
 * service in root `vercel.ts` and excluded from this matcher.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const identity = await getDashboardIdentity(request);
  if (identity) {
    return NextResponse.next();
  }

  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: "Vercel Passport authentication required." },
      { headers: { "Cache-Control": "no-store" }, status: 401 }
    );
  }

  return new NextResponse(
    `<!doctype html>
<html lang="en" class="vbg-report">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Sign in required | Software factory</title>
  <link rel="stylesheet" href="/vercel-brand.css" />
</head>
<body class="vbg-report">
  <div class="vbg-shell">
    <header class="vbg-header">
      <div class="vbg-masthead">
        <span class="vbg-identity"><span class="vbg-wordmark" role="img" aria-label="Vercel"></span></span>
        <div class="vbg-document-meta"><span class="vbg-state">Authentication required</span></div>
      </div>
    </header>
    <main id="main" class="vbg-section">
      <div class="vbg-reading vbg-flow">
        <h1 class="vbg-title">Sign in with Vercel Passport</h1>
        <p class="vbg-lede">Access to the software factory dashboard requires an authenticated Vercel Passport session.</p>
        <p class="vbg-meta">Sign in through Vercel Deployment Protection or Passport and reload this page.</p>
      </div>
    </main>
    <footer class="vbg-footer">
      <span class="vbg-logo" role="img" aria-label="Vercel"></span>
      <span>Protected by Vercel Passport</span>
    </footer>
  </div>
</body>
</html>`,
    {
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "text/html; charset=utf-8",
      },
      status: 401,
    }
  );
}

export const config = {
  matcher: [
    "/((?!eve/|_eve_internal/|_next/static/|_next/image/|vercel-brand\\.css|favicon\\.ico).*)",
  ],
};
