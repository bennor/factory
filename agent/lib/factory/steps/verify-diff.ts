import {
  createGitHubClient,
  type GitHubCompareResult,
} from "../../github/api.js";
import type { DiffGateResult } from "../types.js";

/**
 * Server-side diff gate run after implementer push and before reviewer.
 *
 * Verifies the pushed branch head SHA, enforces file and line change caps,
 * blocks protected paths, and scans changed patches for secret patterns.
 */

export const MAX_DIFF_FILES = 40;
export const MAX_DIFF_LINES = 2500;
export const MAX_LOCKFILE_DIFF_LINES = 15_000;

const LOCKFILE_PATTERN =
  /(?:^|\/)(?:pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?)$/;

const PROTECTED_PATH_PATTERNS: readonly RegExp[] = [
  /^\.github\/workflows\//,
  /^\.github\/actions\//,
  /(?:^|\/)\.gitmodules$/,
  /(?:^|\/)AGENTS\.md$/,
  /(?:^|\/)CLAUDE\.md$/,
];

const SECRET_PATTERNS: readonly {
  readonly name: string;
  readonly pattern: RegExp;
}[] = [
  { name: "GitHub token", pattern: /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/ },
  {
    name: "GitHub fine-grained PAT",
    pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  },
  { name: "AWS access key", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  {
    name: "Private key header",
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/,
  },
  { name: "Vercel token", pattern: /\bvck_[A-Za-z0-9]{20,}\b/ },
];

/** Pure diff evaluation helper exported for deterministic unit tests. */
export function evaluateDiff(compare: GitHubCompareResult): DiffGateResult {
  const violations: string[] = [];

  if (!compare.headSha || compare.aheadBy <= 0) {
    violations.push("Branch has no commits ahead of base branch.");
  }

  const filesChanged = compare.files.length;
  let codeLinesChanged = 0;
  let lockfileLinesChanged = 0;
  for (const file of compare.files) {
    const fileLines = file.additions + file.deletions;
    if (LOCKFILE_PATTERN.test(file.filename)) {
      lockfileLinesChanged += fileLines;
    } else {
      codeLinesChanged += fileLines;
    }
  }
  const linesChanged = codeLinesChanged + lockfileLinesChanged;

  if (filesChanged > MAX_DIFF_FILES) {
    violations.push(
      `Diff modifies ${filesChanged} files, exceeding cap of ${MAX_DIFF_FILES}.`
    );
  }
  if (codeLinesChanged > MAX_DIFF_LINES) {
    violations.push(
      `Diff modifies ${codeLinesChanged} non-lockfile lines, exceeding cap of ${MAX_DIFF_LINES}.`
    );
  }
  if (lockfileLinesChanged > MAX_LOCKFILE_DIFF_LINES) {
    violations.push(
      `Diff modifies ${lockfileLinesChanged} lockfile lines, exceeding cap of ${MAX_LOCKFILE_DIFF_LINES}.`
    );
  }

  for (const file of compare.files) {
    if (
      PROTECTED_PATH_PATTERNS.some((pattern) => pattern.test(file.filename))
    ) {
      violations.push(`Diff touches protected path '${file.filename}'.`);
    }
    const addedLines = file.patch
      .split("\n")
      .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
      .join("\n");
    for (const secret of SECRET_PATTERNS) {
      if (secret.pattern.test(addedLines)) {
        violations.push(
          `Potential secret (${secret.name}) detected in '${file.filename}'.`
        );
      }
    }
  }

  return {
    filesChanged,
    headSha: compare.headSha,
    linesChanged,
    ok: violations.length === 0,
    violations,
  };
}

/** Fetch the pushed branch diff from GitHub and run all diff-gate checks. */
export async function verifyPushedDiff(
  repoFullName: string,
  baseBranch: string,
  branch: string
): Promise<DiffGateResult> {
  "use step";

  const client = createGitHubClient(repoFullName);
  const headSha = await client.getBranchHead(branch);
  if (!headSha) {
    return {
      filesChanged: 0,
      headSha: "",
      linesChanged: 0,
      ok: false,
      violations: [`Assigned branch '${branch}' does not exist on remote.`],
    };
  }
  const compare = await client.compareCommits(baseBranch, branch);
  return evaluateDiff({
    ...compare,
    headSha: compare.headSha || headSha,
  });
}
