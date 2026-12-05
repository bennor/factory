/**
 * Multi-repo allowlist parsing, validation, and canonicalization.
 *
 * The factory accepts webhooks and workflow runs only for repositories listed
 * in `FACTORY_REPOS` (comma-separated `owner/repo`), falling back to
 * `FACTORY_REPO` for single-repo configurations. Any repository outside this
 * allowlist fails closed.
 */

export interface RepoSpec {
  readonly fullName: string;
  readonly owner: string;
  readonly repo: string;
}

const REPO_PATTERN =
  /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9._-]+$/;

/** Parse and validate a comma-separated list of `owner/repo` entries. */
export function parseAllowedRepos(
  raw: string | undefined
): readonly RepoSpec[] {
  const entries = (raw ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

  if (entries.length === 0) {
    throw new Error(
      "FACTORY_REPOS (or FACTORY_REPO) must list at least one GitHub repository in owner/repo format (e.g. 'acme/widgets,acme/portal')."
    );
  }

  const seen = new Set<string>();
  const specs: RepoSpec[] = [];

  for (const entry of entries) {
    if (!REPO_PATTERN.test(entry)) {
      throw new Error(
        `Invalid repository '${entry}' in FACTORY_REPOS. Expected owner/repo format (e.g. 'acme/widgets').`
      );
    }
    const key = entry.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const [owner = "", repo = ""] = entry.split("/");
    specs.push({ fullName: entry, owner, repo });
  }

  return specs;
}

const rawRepoList = process.env.FACTORY_REPOS ?? process.env.FACTORY_REPO;

/** Validated list of repositories this factory instance is permitted to touch. */
export const ALLOWED_REPO_LIST: readonly RepoSpec[] =
  parseAllowedRepos(rawRepoList);

const ALLOWED_BY_LOWER = new Map<string, RepoSpec>(
  ALLOWED_REPO_LIST.map((spec) => [spec.fullName.toLowerCase(), spec])
);

/** Default repository used when local dev TUI omits an explicit target. */
export const DEFAULT_FACTORY_REPO: RepoSpec = ALLOWED_REPO_LIST[0] as RepoSpec;

/** True when `fullName` (case-insensitive) is on the allowlist. */
export function isAllowedRepo(
  fullName: string | null | undefined,
  allowlist: ReadonlyMap<string, RepoSpec> = ALLOWED_BY_LOWER
): boolean {
  if (!fullName) {
    return false;
  }
  return allowlist.has(fullName.trim().toLowerCase());
}

/** Resolve a candidate repository name against the allowlist or throw. */
export function assertAllowedRepo(
  fullName: string | null | undefined,
  allowlist: ReadonlyMap<string, RepoSpec> = ALLOWED_BY_LOWER
): RepoSpec {
  const spec = fullName
    ? allowlist.get(fullName.trim().toLowerCase())
    : undefined;
  if (!spec) {
    throw new Error(
      `Repository '${String(fullName ?? "")}' is not in FACTORY_REPOS allowlist.`
    );
  }
  return spec;
}

/** Literal HTTPS clone/push URL for a validated repository. */
export const repoRemoteUrl = (spec: RepoSpec): string =>
  `https://github.com/${spec.owner}/${spec.repo}.git`;

/** Filesystem- and Blob-safe prefix for a validated repository. */
export const repoSlug = (spec: RepoSpec): string =>
  `${spec.owner.toLowerCase()}__${spec.repo.toLowerCase()}`;
