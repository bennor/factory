import { describe, expect, test, vi } from "vitest";
import { createGitHubClient, type RestTokenScope } from "#lib/github/api.js";
import type { RepoSpec } from "#lib/repos.js";

describe("createGitHubClient", () => {
  test("refuses repositories outside the allowlist", () => {
    expect(() => createGitHubClient("evil/repo")).toThrow(/FACTORY_REPOS/);
  });

  test("hardcodes draft: true on PR creation and uses repo-triage scope", async () => {
    const minted: Array<{ repo: string; scope: RestTokenScope }> = [];
    const calls: Array<{ body?: string; method?: string; url: string }> = [];

    const client = createGitHubClient("acme/portal", {
      fetchFn: vi.fn(async (input, init) => {
        calls.push({
          body: typeof init?.body === "string" ? init.body : undefined,
          method: init?.method,
          url: String(input),
        });
        return new Response(
          JSON.stringify({
            base: { ref: "main" },
            body: "PR body",
            draft: true,
            head: { ref: "factory/issue-7-fix", sha: "abc123" },
            html_url: "https://github.com/acme/portal/pull/9",
            number: 9,
            state: "open",
            title: "Fix bug",
            user: { login: "factory[bot]" },
          }),
          { status: 201 }
        );
      }) as typeof fetch,
      mintToken: async (spec: RepoSpec, scope: RestTokenScope) => {
        minted.push({ repo: spec.fullName, scope });
        return "ghs_test_token";
      },
    });

    const pr = await client.createDraftPullRequest({
      base: "main",
      body: "PR body",
      head: "factory/issue-7-fix",
      title: "Fix bug",
    });

    expect(pr.number).toBe(9);
    expect(pr.draft).toBe(true);
    expect(minted).toEqual([{ repo: "acme/portal", scope: "repo-triage" }]);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      "https://api.github.com/repos/acme/portal/pulls"
    );
    expect(JSON.parse(calls[0]?.body ?? "{}")).toMatchObject({ draft: true });
  });

  test("strips repo/org/user/owner qualifiers from searchIssues queries", async () => {
    let capturedUrl = "";
    const client = createGitHubClient("acme/widgets", {
      fetchFn: vi.fn(async (input) => {
        capturedUrl = String(input);
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }) as typeof fetch,
      mintToken: async () => "ghs_test_token",
    });

    await client.searchIssues("repo:evil/other org:bad login crash");
    expect(decodeURIComponent(capturedUrl)).toContain(
      "repo:acme/widgets is:issue login crash"
    );
    expect(decodeURIComponent(capturedUrl)).not.toContain("evil/other");
  });
});
