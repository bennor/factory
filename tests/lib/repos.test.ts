import { describe, expect, test } from "vitest";
import {
  ALLOWED_REPO_LIST,
  assertAllowedRepo,
  isAllowedRepo,
  parseAllowedRepos,
  repoRemoteUrl,
  repoSlug,
} from "#lib/repos.js";

describe("parseAllowedRepos", () => {
  test("parses and deduplicates comma-separated owner/repo entries", () => {
    const parsed = parseAllowedRepos(
      " acme/widgets , Acme/Widgets , acme/portal "
    );
    expect(parsed).toEqual([
      { fullName: "acme/widgets", owner: "acme", repo: "widgets" },
      { fullName: "acme/portal", owner: "acme", repo: "portal" },
    ]);
  });

  test("throws when empty or invalid", () => {
    expect(() => parseAllowedRepos("")).toThrow(/at least one/);
    expect(() => parseAllowedRepos(undefined)).toThrow(/at least one/);
    expect(() => parseAllowedRepos("acme/widgets,not-a-repo")).toThrow(
      /Invalid repository/
    );
    expect(() => parseAllowedRepos("https://github.com/acme/widgets")).toThrow(
      /Invalid repository/
    );
  });
});

describe("allowlist checks", () => {
  test("matches configured repositories case-insensitively and rejects others", () => {
    expect(ALLOWED_REPO_LIST.map((r) => r.fullName)).toEqual([
      "acme/widgets",
      "acme/portal",
    ]);
    expect(isAllowedRepo("acme/widgets")).toBe(true);
    expect(isAllowedRepo("ACME/PORTAL")).toBe(true);
    expect(isAllowedRepo("evil/repo")).toBe(false);
    expect(isAllowedRepo("")).toBe(false);
    expect(isAllowedRepo(null)).toBe(false);
  });

  test("assertAllowedRepo returns canonical spec and throws for unlisted repos", () => {
    const spec = assertAllowedRepo("ACME/PORTAL");
    expect(spec).toEqual({
      fullName: "acme/portal",
      owner: "acme",
      repo: "portal",
    });
    expect(repoRemoteUrl(spec)).toBe("https://github.com/acme/portal.git");
    expect(repoSlug(spec)).toBe("acme__portal");
    expect(() => assertAllowedRepo("evil/repo")).toThrow(/FACTORY_REPOS/);
  });
});
