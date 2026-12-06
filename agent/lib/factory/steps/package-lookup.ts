import { createGitHubClient } from "../../github/api.js";
import {
  assessPackageVersion,
  detectPackageManager,
  isPackageManifestPath,
  type NpmRegistryMetadata,
  type PackageLookupReport,
  type PackageVersionAssessment,
  parsePackageManifest,
  sortPackageAssessments,
} from "../packages.js";

/**
 * Deterministic `"use step"` that scans every `package.json` in an allowlisted
 * repository via narrowed `repo-read` GitHub REST calls and queries the public
 * npm registry directly from the app runtime (no LLM, no sandbox egress).
 */

const MAX_MANIFESTS = 20;
const REGISTRY_TIMEOUT_MS = 8000;
const REGISTRY_CONCURRENCY = 8;

async function fetchNpmMetadata(
  pkgName: string
): Promise<NpmRegistryMetadata | null> {
  try {
    const encoded = pkgName.startsWith("@")
      ? `@${encodeURIComponent(pkgName.slice(1))}`
      : encodeURIComponent(pkgName);
    const response = await fetch(`https://registry.npmjs.org/${encoded}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS),
    });
    if (!response.ok) {
      return null;
    }
    return (await response.json()) as NpmRegistryMetadata;
  } catch {
    return null;
  }
}

async function fetchRegistryBatch(
  names: readonly string[]
): Promise<ReadonlyMap<string, NpmRegistryMetadata | null>> {
  const results = new Map<string, NpmRegistryMetadata | null>();
  for (let i = 0; i < names.length; i += REGISTRY_CONCURRENCY) {
    const slice = names.slice(i, i + REGISTRY_CONCURRENCY);
    // biome-ignore lint/performance/noAwaitInLoops: bounded concurrency batching against registry.npmjs.org
    const entries = await Promise.all(
      slice.map(async (name) => [name, await fetchNpmMetadata(name)] as const)
    );
    for (const [name, meta] of entries) {
      results.set(name, meta);
    }
  }
  return results;
}

export async function lookupRepoPackages(
  repoFullName: string,
  baseBranch: string,
  options?: { readonly minReleaseAgeHours?: number }
): Promise<PackageLookupReport> {
  "use step";

  const minReleaseAgeHours = options?.minReleaseAgeHours ?? 48;
  const client = createGitHubClient(repoFullName);
  const treePaths = await client.listRepoTree(baseBranch);
  const manifestPaths = treePaths
    .filter(isPackageManifestPath)
    .sort()
    .slice(0, MAX_MANIFESTS);

  const rawManifests = await Promise.all(
    manifestPaths.map(async (path) => ({
      path,
      raw: await client.getFileContent(path, baseBranch),
    }))
  );

  const parsed = rawManifests
    .map((item) =>
      item.raw ? parsePackageManifest(item.path, item.raw) : null
    )
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const rootManifest = parsed.find((m) => m.path === "package.json") ?? null;
  const { lockfilePath, packageManager } = detectPackageManager(
    treePaths,
    rootManifest?.packageManagerField ?? null
  );

  const uniqueNames = [
    ...new Set(
      parsed.flatMap((manifest) => manifest.dependencies.map((d) => d.name))
    ),
  ];
  const registryMap = await fetchRegistryBatch(uniqueNames);

  const nowMs = Date.now();
  const assessments: PackageVersionAssessment[] = [];
  for (const manifest of parsed) {
    for (const dep of manifest.dependencies) {
      assessments.push(
        assessPackageVersion({
          currentSpec: dep.currentSpec,
          manifestPath: manifest.path,
          minReleaseAgeHours,
          name: dep.name,
          nowMs,
          registry: registryMap.get(dep.name) ?? null,
          section: dep.section,
        })
      );
    }
  }

  return {
    generatedAt: new Date(nowMs).toISOString(),
    lockfilePath,
    manifests: parsed.map((m) => m.path),
    minReleaseAgeHours,
    packageManager,
    packages: sortPackageAssessments(assessments),
  };
}
