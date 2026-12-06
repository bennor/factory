import { NextRequest } from "next/server";
import { afterEach, describe, expect, test } from "vitest";
import { getDashboardIdentity } from "../../apps/web/lib/auth.js";
import { proxy } from "../../apps/web/proxy.js";

describe("Vercel Passport dashboard guard", () => {
  const originalVercelEnv = process.env.VERCEL_ENV;
  const originalRequireVerified = process.env.PASSPORT_REQUIRE_VERIFIED;

  afterEach(() => {
    if (originalVercelEnv === undefined) {
      delete process.env.VERCEL_ENV;
    } else {
      process.env.VERCEL_ENV = originalVercelEnv;
    }
    if (originalRequireVerified === undefined) {
      delete process.env.PASSPORT_REQUIRE_VERIFIED;
    } else {
      process.env.PASSPORT_REQUIRE_VERIFIED = originalRequireVerified;
    }
  });

  test("rejects unauthenticated dashboard pages with 401 in production", async () => {
    process.env.VERCEL_ENV = "production";
    const req = new NextRequest(
      "https://bennor-factory.playground-vercel.tools/"
    );
    const res = await proxy(req);
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).toContain("Sign in with Vercel Passport");
  });

  test("rejects unauthenticated API requests with 401 JSON in production", async () => {
    process.env.VERCEL_ENV = "production";
    const req = new NextRequest(
      "https://bennor-factory.playground-vercel.tools/api/runs"
    );
    const res = await proxy(req);
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as { error?: string };
    expect(body.error).toContain("Vercel Passport");
  });

  test("getDashboardIdentity fails closed without a verified token in production", async () => {
    process.env.VERCEL_ENV = "production";
    const req = new NextRequest(
      "https://bennor-factory.playground-vercel.tools/"
    );
    expect(await getDashboardIdentity(req)).toBeNull();
  });
});
