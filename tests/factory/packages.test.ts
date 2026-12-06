import { describe, expect, test } from "vitest";
import {
  assessPackageVersion,
  detectPackageManager,
  formatPackageReportForPrompt,
  isPackageManifestPath,
  parsePackageManifest,
  sortPackageAssessments,
} from "#lib/factory/packages.js";

describe("deterministic package lookup helpers", () => {
  test("finds non-vendored package.json manifests across monorepos", () => {
    expect(isPackageManifestPath("package.json")).toBe(true);
    expect(isPackageManifestPath("apps/web/package.json")).toBe(true);
    expect(isPackageManifestPath("node_modules/next/package.json")).toBe(false);
    expect(isPackageManifestPath(".next/package.json")).toBe(false);
    expect(isPackageManifestPath("packages/ui/tsconfig.json")).toBe(false);
  });

  test("detects package manager and lockfile cleanly", () => {
    expect(
      detectPackageManager(["package.json", "pnpm-lock.yaml"], null)
    ).toEqual({ lockfilePath: "pnpm-lock.yaml", packageManager: "pnpm" });
    expect(
      detectPackageManager(["package.json", "package-lock.json"], null)
    ).toEqual({ lockfilePath: "package-lock.json", packageManager: "npm" });
    expect(detectPackageManager(["package.json"], "yarn@4.15.0")).toEqual({
      lockfilePath: null,
      packageManager: "yarn",
    });
  });

  test("parses registry dependencies while skipping workspace/file/git specs", () => {
    const manifest = parsePackageManifest(
      "package.json",
      JSON.stringify({
        dependencies: {
          "@acme/internal": "workspace:*",
          next: "^16.1.0",
          react: "^19.0.0",
        },
        devDependencies: {
          localpkg: "file:../localpkg",
          vitest: "^4.0.1",
        },
        packageManager: "pnpm@12.21.0",
      })
    );
    expect(manifest?.packageManagerField).toBe("pnpm@12.21.0");
    expect(manifest?.dependencies.map((d) => d.name)).toEqual([
      "next",
      "react",
      "vitest",
    ]);
  });

  test("enforces 48h cooldown and separates patch, minor, and major updates", () => {
    const nowMs = Date.parse("2026-12-06T12:00:00.000Z");
    const registry = {
      time: {
        "16.1.0": "2026-10-01T00:00:00.000Z",
        "16.2.0": "2026-12-01T00:00:00.000Z",
        "16.2.1": "2026-12-06T00:00:00.000Z", // only 12h old -> skip
        "17.0.0": "2026-11-20T00:00:00.000Z", // newer major
      },
      versions: {
        "16.1.0": {},
        "16.2.0": {},
        "16.2.1": {},
        "16.3.0-canary.1": {},
        "17.0.0": {},
      },
    };
    const next = assessPackageVersion({
      currentSpec: "^16.1.0",
      manifestPath: "package.json",
      minReleaseAgeHours: 48,
      name: "next",
      nowMs,
      registry,
      section: "dependencies",
    });
    expect(next).toMatchObject({
      latestMajor: "17.0.0",
      latestSameMajor: "16.2.0",
      skippedRecent: "16.2.1",
      updateKind: "minor",
    });

    const patchOnly = assessPackageVersion({
      currentSpec: "^4.0.1",
      manifestPath: "package.json",
      minReleaseAgeHours: 48,
      name: "vitest",
      nowMs,
      registry: {
        time: { "4.0.2": "2026-11-01T00:00:00.000Z" },
        versions: { "4.0.1": {}, "4.0.2": {} },
      },
      section: "devDependencies",
    });
    expect(patchOnly.updateKind).toBe("patch");

    const ordered = sortPackageAssessments([next, patchOnly]);
    expect(ordered.map((p) => p.name)).toEqual(["vitest", "next"]);

    const formatted = formatPackageReportForPrompt({
      generatedAt: "2026-12-06T12:00:00.000Z",
      lockfilePath: "pnpm-lock.yaml",
      manifests: ["package.json"],
      minReleaseAgeHours: 48,
      packageManager: "pnpm",
      packages: ordered,
    });
    expect(formatted).toContain("package manager: pnpm");
    expect(formatted).toContain("| package.json | next |");
    expect(formatted).toContain("| 16.2.0 | 16.2.1 | 17.0.0 | minor |");
  });
});
