import type { SessionAuthContext } from "eve/context";
import { beforeEach, describe, expect, test } from "vitest";
import { artifactKey } from "#lib/artifacts/config.js";
import {
  assertMatchesPinnedBranch,
  buildBranchName,
  clearRunPin,
  readRunPin,
  writeRunPin,
} from "#lib/factory/branch.js";
import {
  acquireRunLock,
  claimCiFixAttempt,
  MAX_CI_FIX_ATTEMPTS,
  releaseRunLock,
  resetMemoryState,
} from "#lib/factory/lock.js";
import {
  renderPullRequestBody,
  sanitizeMentions,
} from "#lib/factory/prompts/pr-body.js";
import { resolveAuthoritativeTarget } from "#lib/factory/steps/bind-target.js";
import {
  evaluateDiff,
  MAX_DIFF_FILES,
  MAX_DIFF_LINES,
} from "#lib/factory/steps/verify-diff.js";
import { assertAllowedRepo } from "#lib/repos.js";
import { stampIssueIntake, stampRepo } from "#lib/trust.js";

const person: SessionAuthContext = {
  attributes: { user_login: "octocat" },
  authenticator: "github",
  principalId: "github:583231",
  principalType: "user",
};

beforeEach(() => {
  resetMemoryState();
});

describe("resolveAuthoritativeTarget (unattended stamp binding)", () => {
  test("accepts matching stamped repo and issue on unattended run", () => {
    const auth = stampRepo(stampIssueIntake(person, 42), "acme/portal");
    const target = resolveAuthoritativeTarget(auth, "acme/portal", 42);
    expect(target.repo.fullName).toBe("acme/portal");
    expect(target.targetId).toBe(42);
  });

  test("rejects model-supplied issueNumber mismatch on unattended run", () => {
    const auth = stampRepo(stampIssueIntake(person, 42), "acme/portal");
    expect(() => resolveAuthoritativeTarget(auth, "acme/portal", 99)).toThrow(
      /does not match stamped #42/
    );
  });

  test("rejects model-supplied repo mismatch on unattended run", () => {
    const auth = stampRepo(stampIssueIntake(person, 42), "acme/portal");
    expect(() => resolveAuthoritativeTarget(auth, "acme/widgets", 42)).toThrow(
      /does not match stamped 'acme\/portal'/
    );
  });

  test("fails closed when unattended run lacks stamped repo", () => {
    const auth = stampIssueIntake(person, 42);
    expect(() => resolveAuthoritativeTarget(auth, "acme/portal", 42)).toThrow(
      /missing server-stamped/
    );
  });
});

describe("per-run branch pinning", () => {
  test("derives deterministic validated branch names", () => {
    expect(buildBranchName("bug", 12, "Fix Login 500!")).toBe(
      "factory/bug-12-fix-login-500"
    );
  });

  test("stores pin and rejects pushes to any other branch", async () => {
    await writeRunPin({
      branch: "factory/bug-12-fix-login",
      createdAt: new Date().toISOString(),
      repo: "acme/portal",
      rootSessionId: "sess_1",
    });
    const pin = await readRunPin("sess_1");
    expect(pin?.branch).toBe("factory/bug-12-fix-login");
    expect(() =>
      assertMatchesPinnedBranch("factory/bug-12-fix-login", pin)
    ).not.toThrow();
    expect(() =>
      assertMatchesPinnedBranch("factory/other-branch", pin)
    ).toThrow(/does not match active run pin/);
    expect(() => assertMatchesPinnedBranch("main", pin)).toThrow(
      /does not match active run pin/
    );
    await clearRunPin("sess_1");
    expect(await readRunPin("sess_1")).toBeNull();
  });
});

describe("server-side diff gate (evaluateDiff)", () => {
  test("passes a clean bounded diff", () => {
    const result = evaluateDiff({
      aheadBy: 1,
      files: [
        {
          additions: 10,
          deletions: 2,
          filename: "src/calculator.ts",
          patch: "+export const rate = 5.99;",
          status: "modified",
        },
      ],
      headSha: "a".repeat(40),
    });
    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
  });

  test.each([
    ".github/workflows/deploy.yml",
    ".github/actions/custom/action.yml",
    ".gitmodules",
    "AGENTS.md",
    "packages/web/CLAUDE.md",
  ])("rejects protected path %s", (filename) => {
    const result = evaluateDiff({
      aheadBy: 1,
      files: [
        {
          additions: 1,
          deletions: 0,
          filename,
          patch: "+x",
          status: "modified",
        },
      ],
      headSha: "a".repeat(40),
    });
    expect(result.ok).toBe(false);
    expect(result.violations[0]).toContain("protected path");
  });

  test("rejects diffs exceeding file or line caps", () => {
    const tooManyFiles = Array.from({ length: MAX_DIFF_FILES + 1 }, (_, i) => ({
      additions: 1,
      deletions: 0,
      filename: `src/file-${i}.ts`,
      patch: "+export const x = 1;",
      status: "added",
    }));
    expect(
      evaluateDiff({ aheadBy: 1, files: tooManyFiles, headSha: "a".repeat(40) })
        .ok
    ).toBe(false);

    expect(
      evaluateDiff({
        aheadBy: 1,
        files: [
          {
            additions: MAX_DIFF_LINES + 1,
            deletions: 0,
            filename: "src/huge.ts",
            patch: "+x",
            status: "modified",
          },
        ],
        headSha: "a".repeat(40),
      }).ok
    ).toBe(false);
  });

  test("rejects secret-like tokens in added lines", () => {
    const result = evaluateDiff({
      aheadBy: 1,
      files: [
        {
          additions: 1,
          deletions: 0,
          filename: "src/config.ts",
          patch: "+const key = 'AKIA1234567890ABCDEF';",
          status: "modified",
        },
      ],
      headSha: "a".repeat(40),
    });
    expect(result.ok).toBe(false);
    expect(result.violations[0]).toContain("Potential secret");
  });
});

describe("Blob run locks and CI attempt cap", () => {
  const repo = assertAllowedRepo("acme/portal");

  test("prevents concurrent runs on the same issue until released", async () => {
    expect(await acquireRunLock(repo, "issue", 7, "sess_a")).toBe(true);
    expect(await acquireRunLock(repo, "issue", 7, "sess_b")).toBe(false);
    await releaseRunLock(repo, "issue", 7);
    expect(await acquireRunLock(repo, "issue", 7, "sess_b")).toBe(true);
  });

  test("stops CI fix attempts strictly at MAX_CI_FIX_ATTEMPTS", async () => {
    expect(MAX_CI_FIX_ATTEMPTS).toBe(2);
    expect(await claimCiFixAttempt(repo, 9)).toEqual({
      allowed: true,
      attempts: 1,
    });
    expect(await claimCiFixAttempt(repo, 9)).toEqual({
      allowed: true,
      attempts: 2,
    });
    expect(await claimCiFixAttempt(repo, 9)).toEqual({
      allowed: false,
      attempts: 2,
    });
  });
});

describe("session-scoped artifacts and PR body rendering", () => {
  test("scopes artifact keys by rootSessionId", () => {
    expect(artifactKey("analysis-plan-abc123", "sess_root")).toBe(
      "artifacts/sess_root/analysis-plan-abc123.md"
    );
    expect(artifactKey("../escape", "sess_root")).toBeNull();
  });

  test("neutralizes @mentions and embeds screenshots and evidence manifest", () => {
    expect(sanitizeMentions("Ping @alice and @team-lead")).toBe(
      "Ping `@alice` and `@team-lead`"
    );
    const body = renderPullRequestBody({
      analyst: {
        acceptance_criteria: ["Shows monthly repayment"],
        affected_surface: ["app/page.tsx"],
        approach: "Update calculator",
        artifact_id: null,
        assumptions: [],
        blocker_reason: null,
        open_questions: [],
        plan: ["Update UI"],
        problem_statement: "Fix display for @everyone",
        risks: [],
        status: "ok",
        test_strategy: "vitest",
      },
      diffGate: {
        filesChanged: 1,
        headSha: "b".repeat(40),
        linesChanged: 12,
        ok: true,
        violations: [],
      },
      implementer: {
        base: "main",
        blocker_reason: null,
        branch: "factory/bug-5-calc",
        change_summary: [{ change: "Added label", path: "app/page.tsx" }],
        deviations: [],
        known_limitations: [],
        pushed: true,
        status: "ok",
        verification: [{ command: "pnpm test", result: "pass" }],
      },
      issueNumber: 5,
      manifest: {
        branch: "factory/bug-5-calc",
        diffGate: { filesChanged: 1, linesChanged: 12, passed: true },
        issueNumber: 5,
        models: {
          implementer: "anthropic/claude-opus-5.5",
          reviewer: "openai/gpt-6-luna-fast",
        },
        repo: "acme/portal",
        reviewedSha: "b".repeat(40),
        schema: "factory-evidence-v1",
        screenshots: [
          {
            caption: "Calculator updated",
            route: "/calculators/repayments",
            url: "https://blob.example/calc.png",
          },
        ],
        sessionId: "sess_root",
        timestamp: "2026-12-06T00:00:00.000Z",
        verdict: "approve",
      },
      reviewer: {
        blocking_findings: [],
        criteria_results: [
          {
            criterion: "Shows monthly repayment",
            evidence: "Verified in screenshot",
            pass: true,
          },
        ],
        reviewed_sha: "b".repeat(40),
        screenshots: [
          {
            caption: "Calculator updated",
            route: "/calculators/repayments",
            url: "https://blob.example/calc.png",
          },
        ],
        suggestions: [],
        summary: "Looks good.",
        verdict: "approve",
      },
    });
    expect(body).toContain("`@everyone`");
    expect(body).toContain(
      "![Calculator updated](https://blob.example/calc.png)"
    );
    expect(body).toContain('"schema": "factory-evidence-v1"');
    expect(body).toContain("Closes #5");
  });
});
