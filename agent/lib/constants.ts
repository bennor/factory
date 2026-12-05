import { ALLOWED_REPO_LIST, DEFAULT_FACTORY_REPO } from "./repos.js";

/**
 * Reads a required environment variable, so misconfiguration fails fast
 * instead of surfacing mid-request.
 */
export function requireEnv(name: string, example: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} environment variable is not set (e.g. '${example}').`
    );
  }
  return value;
}

/**
 * Default repository from `FACTORY_REPOS` (or `FACTORY_REPO`), retained for
 * single-repo fallback callers such as local dev TUI runs.
 */
export const FACTORY_REPO = DEFAULT_FACTORY_REPO.fullName;

/** Allowlisted repositories configured for this factory deployment. */
export const FACTORY_REPOS = ALLOWED_REPO_LIST;

/** {@link FACTORY_REPO} split into `owner` and `repo`. */
export const factoryRepo = {
  owner: DEFAULT_FACTORY_REPO.owner,
  repo: DEFAULT_FACTORY_REPO.repo,
};

/** The GitHub label that hands an issue to the factory. */
export const FACTORY_LABEL = process.env.FACTORY_LABEL ?? "factory";

/** Branch-name prefix for the factory's own feature branches. */
export const FACTORY_BRANCH_PREFIX =
  process.env.FACTORY_BRANCH_PREFIX ?? "factory/";
