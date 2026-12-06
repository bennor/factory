/**
 * Pure, deterministic helpers for discovering `package.json` manifests in a
 * repository, evaluating npm registry metadata against semver and release-age
 * cooldown rules (default 48 hours), and formatting sanitized dependency reports
 * for downstream stations without exposing proprietary source code.
 */

export type PackageManagerKind = "pnpm" | "npm" | "yarn" | "bun";

export type DependencySection =
  | "dependencies"
  | "devDependencies"
  | "optionalDependencies"
  | "peerDependencies";

export interface ManifestDependency {
  readonly currentSpec: string;
  readonly name: string;
  readonly section: DependencySection;
}

export interface ParsedPackageManifest {
  readonly dependencies: readonly ManifestDependency[];
  readonly enginesNode: string | null;
  readonly packageManagerField: string | null;
  readonly path: string;
}

export interface NpmRegistryMetadata {
  readonly time?: Readonly<Record<string, string>>;
  readonly versions?: Readonly<Record<string, unknown>>;
}

export type PackageUpdateKind =
  | "patch"
  | "minor"
  | "major_only"
  | "up_to_date"
  | "unknown";

export interface PackageVersionAssessment {
  readonly currentSpec: string;
  readonly currentVersion: string | null;
  readonly latestMajor: string | null;
  readonly latestMajorPublishedAt: string | null;
  readonly latestSameMajor: string | null;
  readonly latestSameMajorPublishedAt: string | null;
  readonly manifestPath: string;
  readonly name: string;
  readonly section: DependencySection;
  readonly skippedRecent: string | null;
  readonly skippedRecentPublishedAt: string | null;
  readonly updateKind: PackageUpdateKind;
}

export interface PackageLookupReport {
  readonly generatedAt: string;
  readonly lockfilePath: string | null;
  readonly manifests: readonly string[];
  readonly minReleaseAgeHours: number;
  readonly packageManager: PackageManagerKind;
  readonly packages: readonly PackageVersionAssessment[];
}

interface SemverParts {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly raw: string;
}

const EXCLUDED_SEGMENTS = new Set([
  ".git",
  ".next",
  ".nuxt",
  ".output",
  ".svelte-kit",
  ".turbo",
  ".vercel",
  "build",
  "coverage",
  "dist",
  "node_modules",
  "out",
  "vendor",
]);

const NON_REGISTRY_PREFIXES = [
  "workspace:",
  "file:",
  "link:",
  "portal:",
  "patch:",
  "git+",
  "git:",
  "http://",
  "https://",
  "github:",
];

const EXACT_SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
const SPEC_SEMVER = /(\d+)\.(\d+)\.(\d+)/;
const LEADING_SLASHES = /^\/+/;

/** True when a repo tree path is a non-vendored `package.json` manifest. */
export function isPackageManifestPath(path: string): boolean {
  const normalized = path.replace(LEADING_SLASHES, "");
  if (normalized !== "package.json" && !normalized.endsWith("/package.json")) {
    return false;
  }
  const segments = normalized.split("/");
  return !segments.some((seg) => EXCLUDED_SEGMENTS.has(seg));
}

/** Detect the repository's package manager and lockfile from the repo tree. */
export function detectPackageManager(
  treePaths: readonly string[],
  rootPackageManagerField: string | null
): {
  readonly lockfilePath: string | null;
  readonly packageManager: PackageManagerKind;
} {
  const pathSet = new Set(treePaths);
  const pmLower = (rootPackageManagerField ?? "").toLowerCase();

  if (pathSet.has("pnpm-lock.yaml") || pmLower.startsWith("pnpm@")) {
    return {
      lockfilePath: pathSet.has("pnpm-lock.yaml") ? "pnpm-lock.yaml" : null,
      packageManager: "pnpm",
    };
  }
  if (
    pathSet.has("bun.lock") ||
    pathSet.has("bun.lockb") ||
    pmLower.startsWith("bun@")
  ) {
    let lockfilePath: string | null = null;
    if (pathSet.has("bun.lock")) {
      lockfilePath = "bun.lock";
    } else if (pathSet.has("bun.lockb")) {
      lockfilePath = "bun.lockb";
    }
    return { lockfilePath, packageManager: "bun" };
  }
  if (pathSet.has("yarn.lock") || pmLower.startsWith("yarn@")) {
    return {
      lockfilePath: pathSet.has("yarn.lock") ? "yarn.lock" : null,
      packageManager: "yarn",
    };
  }
  return {
    lockfilePath: pathSet.has("package-lock.json") ? "package-lock.json" : null,
    packageManager: "npm",
  };
}

function isRegistrySpec(spec: string): boolean {
  const trimmed = spec.trim();
  if (!trimmed || trimmed === "*" || trimmed === "latest") {
    return false;
  }
  return !NON_REGISTRY_PREFIXES.some((prefix) => trimmed.startsWith(prefix));
}

const DEPENDENCY_SECTIONS: readonly DependencySection[] = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
];

/** Parse a single `package.json` file into registry-addressable dependencies. */
export function parsePackageManifest(
  path: string,
  raw: string
): ParsedPackageManifest | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const dependencies: ManifestDependency[] = [];
    for (const section of DEPENDENCY_SECTIONS) {
      const block = parsed[section];
      if (!block || typeof block !== "object" || Array.isArray(block)) {
        continue;
      }
      for (const [name, value] of Object.entries(
        block as Record<string, unknown>
      )) {
        if (typeof value === "string" && isRegistrySpec(value)) {
          dependencies.push({ currentSpec: value.trim(), name, section });
        }
      }
    }
    const engines = parsed.engines as Record<string, unknown> | undefined;
    return {
      dependencies,
      enginesNode: typeof engines?.node === "string" ? engines.node : null,
      packageManagerField:
        typeof parsed.packageManager === "string"
          ? parsed.packageManager
          : null,
      path,
    };
  } catch {
    return null;
  }
}

function parseExactSemver(version: string): SemverParts | null {
  const match: RegExpExecArray | null = EXACT_SEMVER.exec(version);
  if (match === null) {
    return null;
  }
  const [, major, minor, patch] = match;
  if (!(major && minor && patch)) {
    return null;
  }
  return {
    major: Number.parseInt(major, 10),
    minor: Number.parseInt(minor, 10),
    patch: Number.parseInt(patch, 10),
    raw: version,
  };
}

function parseSpecSemver(spec: string): SemverParts | null {
  const match: RegExpExecArray | null = SPEC_SEMVER.exec(spec);
  if (match === null) {
    return null;
  }
  const [, major, minor, patch] = match;
  if (!(major && minor && patch)) {
    return null;
  }
  return {
    major: Number.parseInt(major, 10),
    minor: Number.parseInt(minor, 10),
    patch: Number.parseInt(patch, 10),
    raw: `${major}.${minor}.${patch}`,
  };
}

function compareSemver(a: SemverParts, b: SemverParts): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
}

function isOlderThanHours(
  publishedIso: string | undefined,
  nowMs: number,
  minAgeHours: number
): boolean {
  if (!publishedIso) {
    return true;
  }
  const publishedMs = Date.parse(publishedIso);
  if (Number.isNaN(publishedMs)) {
    return true;
  }
  return nowMs - publishedMs >= minAgeHours * 3_600_000;
}

function classifyUpdateKind(
  current: SemverParts,
  latestSameMajor: SemverParts | null,
  latestMajor: SemverParts | null
): PackageUpdateKind {
  if (latestSameMajor && compareSemver(latestSameMajor, current) > 0) {
    return latestSameMajor.minor > current.minor ? "minor" : "patch";
  }
  if (latestMajor && latestMajor.major > current.major) {
    return "major_only";
  }
  return "up_to_date";
}

/** Evaluate a single package against npm registry metadata and a cooldown window. */
export function assessPackageVersion(params: {
  readonly currentSpec: string;
  readonly manifestPath: string;
  readonly minReleaseAgeHours?: number;
  readonly name: string;
  readonly nowMs?: number;
  readonly registry: NpmRegistryMetadata | null;
  readonly section: DependencySection;
}): PackageVersionAssessment {
  const current = parseSpecSemver(params.currentSpec);
  if (!(current && params.registry?.versions)) {
    return {
      currentSpec: params.currentSpec,
      currentVersion: current?.raw ?? null,
      latestMajor: null,
      latestMajorPublishedAt: null,
      latestSameMajor: null,
      latestSameMajorPublishedAt: null,
      manifestPath: params.manifestPath,
      name: params.name,
      section: params.section,
      skippedRecent: null,
      skippedRecentPublishedAt: null,
      updateKind: "unknown",
    };
  }

  const nowMs = params.nowMs ?? Date.now();
  const minAgeHours = params.minReleaseAgeHours ?? 48;
  const times = params.registry.time ?? {};

  const stable = Object.keys(params.registry.versions)
    .map(parseExactSemver)
    .filter((v): v is SemverParts => v !== null)
    .sort((a, b) => compareSemver(b, a));

  const sameMajorEligible =
    stable.find(
      (v) =>
        v.major === current.major &&
        isOlderThanHours(times[v.raw], nowMs, minAgeHours)
    ) ?? null;

  const sameMajorRecent =
    stable.find(
      (v) =>
        v.major === current.major &&
        !isOlderThanHours(times[v.raw], nowMs, minAgeHours) &&
        (!sameMajorEligible || compareSemver(v, sameMajorEligible) > 0)
    ) ?? null;

  const latestMajorEligible =
    stable.find(
      (v) =>
        v.major > current.major &&
        isOlderThanHours(times[v.raw], nowMs, minAgeHours)
    ) ?? null;

  return {
    currentSpec: params.currentSpec,
    currentVersion: current.raw,
    latestMajor: latestMajorEligible?.raw ?? null,
    latestMajorPublishedAt: latestMajorEligible
      ? (times[latestMajorEligible.raw] ?? null)
      : null,
    latestSameMajor: sameMajorEligible?.raw ?? null,
    latestSameMajorPublishedAt: sameMajorEligible
      ? (times[sameMajorEligible.raw] ?? null)
      : null,
    manifestPath: params.manifestPath,
    name: params.name,
    section: params.section,
    skippedRecent: sameMajorRecent?.raw ?? null,
    skippedRecentPublishedAt: sameMajorRecent
      ? (times[sameMajorRecent.raw] ?? null)
      : null,
    updateKind: classifyUpdateKind(
      current,
      sameMajorEligible,
      latestMajorEligible
    ),
  };
}

const UPDATE_ORDER: Readonly<Record<PackageUpdateKind, number>> = {
  major_only: 2,
  minor: 1,
  patch: 0,
  unknown: 4,
  up_to_date: 3,
};

/** Sort assessments least-complicated first (patch -> minor -> major -> up_to_date). */
export function sortPackageAssessments(
  items: readonly PackageVersionAssessment[]
): readonly PackageVersionAssessment[] {
  return [...items].sort(
    (a, b) =>
      UPDATE_ORDER[a.updateKind] - UPDATE_ORDER[b.updateKind] ||
      a.manifestPath.localeCompare(b.manifestPath) ||
      a.name.localeCompare(b.name)
  );
}

/** Render a compact, source-free package audit table for researcher/analyst/implementer. */
export function formatPackageReportForPrompt(
  report: PackageLookupReport
): string {
  const lines: string[] = [
    `Deterministic package lookup (cooldown: ${report.minReleaseAgeHours}h, package manager: ${report.packageManager}${report.lockfilePath ? `, lockfile: ${report.lockfilePath}` : ""}):`,
    `Manifests inspected (${report.manifests.length}): ${report.manifests.join(", ")}`,
    "",
    "| Manifest | Package | Section | Current | Eligible same-major (>=48h) | Skipped (<48h) | Newer major (>=48h) | Update kind |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const pkg of report.packages) {
    lines.push(
      `| ${pkg.manifestPath} | ${pkg.name} | ${pkg.section} | ${pkg.currentSpec} | ${pkg.latestSameMajor ?? "-"} | ${pkg.skippedRecent ?? "-"} | ${pkg.latestMajor ?? "-"} | ${pkg.updateKind} |`
    );
  }
  return lines.join("\n");
}
