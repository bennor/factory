import { describe, expect, test } from "vitest";
import { assertProductionSafety } from "#lib/safety-boot.js";

describe("assertProductionSafety", () => {
  test("allows overrides outside production", () => {
    expect(() =>
      assertProductionSafety({
        FACTORY_ALLOW_INSTALL_SCRIPTS: "1",
        FACTORY_ALLOW_WORKFLOW_CHANGES: "1",
        FACTORY_SANDBOX_EGRESS: "open",
        FACTORY_TOKEN_FALLBACK: "installation",
        VERCEL_ENV: "preview",
      })
    ).not.toThrow();
  });

  test("allows hardened production config", () => {
    expect(() =>
      assertProductionSafety({
        FACTORY_SANDBOX_EGRESS: "restricted",
        FACTORY_TOKEN_FALLBACK: "none",
        VERCEL_ENV: "production",
      })
    ).not.toThrow();
  });

  test.each([
    ["FACTORY_SANDBOX_EGRESS", "open"],
    ["FACTORY_ALLOW_INSTALL_SCRIPTS", "1"],
    ["FACTORY_ALLOW_WORKFLOW_CHANGES", "1"],
    ["FACTORY_TOKEN_FALLBACK", "repository"],
    ["FACTORY_TOKEN_FALLBACK", "installation"],
  ])("throws in production when %s=%s", (key, value) => {
    expect(() =>
      assertProductionSafety({
        VERCEL_ENV: "production",
        [key]: value,
      })
    ).toThrow(/Refusing to boot factory in production/);
  });
});
