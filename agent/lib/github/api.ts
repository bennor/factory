import { getToken } from "@vercel/connect";
import { assertAllowedRepo, type RepoSpec } from "../repos.js";
import { GITHUB_CONNECTOR } from "./credentials.js";

/**
 * Typed GitHub REST API client pinned strictly to an allowlisted repository.
 *
 * Mints per-call narrowed Vercel Connect installation tokens (`repo-read` or
 * `repo-triage`) with zero fallback widening. Every write operation is
 * explicit, parameterized, and scoped to the single validated repository.
 */

export type RestTokenScope = "repo-read" | "repo-triage";

const REST_SCOPE_PERMISSIONS: Readonly<
  Record<
    RestTokenScope,
    {
      readonly optional: readonly string[];
      readonly required: readonly string[];
    }
  >
> = {
  "repo-read": {
    optional: [
      "actions:read",
      "checks:read",
      "deployments:read",
      "statuses:read",
    ],
    required: ["contents:read", "issues:read", "pull_requests:read"],
  },
  "repo-triage": {
    optional: [
      "actions:read",
      "checks:read",
      "deployments:read",
      "statuses:read",
    ],
    required: ["contents:read", "issues:write", "pull_requests:write"],
  },
};

export interface GitHubIssue {
  readonly authorLogin: string;
  readonly body: string;
  readonly labels: readonly string[];
  readonly number: number;
  readonly state: string;
  readonly title: string;
}

export interface GitHubIssueComment {
  readonly authorAssociation: string;
  readonly authorLogin: string;
  readonly body: string;
  readonly createdAt: string;
  readonly isBot: boolean;
}

export interface GitHubLabel {
  readonly description: string;
  readonly name: string;
}

export interface GitHubIssueSummary {
  readonly number: number;
  readonly state: string;
  readonly title: string;
}

export interface GitHubPullRequest {
  readonly authorLogin: string;
  readonly baseRef: string;
  readonly body: string;
  readonly draft: boolean;
  readonly headRef: string;
  readonly headSha: string;
  readonly htmlUrl: string;
  readonly merged?: boolean;
  readonly number: number;
  readonly state: string;
  readonly title: string;
}

export interface GitHubDeployment {
  readonly created_at?: string;
  readonly environment: string;
  readonly id: number;
}

export interface GitHubDeploymentStatus {
  readonly description?: string | null;
  readonly environment_url?: string | null;
  readonly log_url?: string | null;
  readonly state: string;
  readonly target_url?: string | null;
}

export interface GitHubCheckRunDetailed {
  readonly conclusion?: string | null;
  readonly html_url?: string | null;
  readonly name: string;
  readonly output?: { readonly title?: string | null } | null;
  readonly status: string;
}

export interface GitHubCommitStatus {
  readonly context: string;
  readonly description?: string | null;
  readonly state: string;
  readonly target_url?: string | null;
}

export interface GitHubDiffFile {
  readonly additions: number;
  readonly deletions: number;
  readonly filename: string;
  readonly patch: string;
  readonly status: string;
}

export interface GitHubCompareResult {
  readonly aheadBy: number;
  readonly files: readonly GitHubDiffFile[];
  readonly headSha: string;
}

export interface GitHubCheckRun {
  readonly conclusion: string | null;
  readonly htmlUrl: string;
  readonly id: number;
  readonly name: string;
  readonly status: string;
}

export interface GitHubClientDependencies {
  readonly fetchFn?: typeof fetch;
  readonly mintToken?: (
    repo: RepoSpec,
    scope: RestTokenScope
  ) => Promise<string>;
}

const API_BASE = "https://api.github.com";

/**
 * Mint a strictly narrowed installation token for `repo` and `scope`.
 * Never falls back to wider repository or installation tokens.
 */
export async function mintNarrowedRestToken(
  spec: RepoSpec,
  scope: RestTokenScope
): Promise<string> {
  const { required, optional } = REST_SCOPE_PERMISSIONS[scope];
  const tryMint = (permissions: readonly string[]) =>
    getToken(GITHUB_CONNECTOR, {
      authorizationDetails: [
        {
          org: spec.owner,
          permissions: [...permissions],
          repositories: [spec.repo],
          type: "github_app_installation",
        },
      ],
      subject: { type: "app" },
    });
  if (optional.length > 0) {
    try {
      return await tryMint([...required, ...optional]);
    } catch {
      // Optional CI read permissions may not be granted on the app; fall back
      // strictly to required permissions for the same scope and repository.
    }
  }
  return tryMint(required);
}

/** Build a typed GitHub REST client pinned to one allowlisted repository. */
export function createGitHubClient(
  repoInput: string,
  deps: GitHubClientDependencies = {}
) {
  const spec = assertAllowedRepo(repoInput);
  const fetchFn = deps.fetchFn ?? fetch;
  const mintToken = deps.mintToken ?? mintNarrowedRestToken;

  const request = async <T>(
    scope: RestTokenScope,
    method: "GET" | "POST",
    path: string,
    body?: unknown
  ): Promise<T> => {
    const token = await mintToken(spec, scope);
    const response = await fetchFn(`${API_BASE}${path}`, {
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "User-Agent": "eve-hardened-factory",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      method,
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(
        `GitHub API ${method} ${path} failed (${response.status}): ${detail.slice(0, 300)}`
      );
    }
    if (response.status === 204) {
      return undefined as T;
    }
    return (await response.json()) as T;
  };

  const repoPath = `/repos/${spec.owner}/${spec.repo}`;

  return {
    async addLabels(
      issueNumber: number,
      labels: readonly string[]
    ): Promise<void> {
      if (labels.length === 0) {
        return;
      }
      await request(
        "repo-triage",
        "POST",
        `${repoPath}/issues/${issueNumber}/labels`,
        {
          labels: [...labels],
        }
      );
    },

    async compareCommits(
      base: string,
      head: string
    ): Promise<GitHubCompareResult> {
      const data = await request<{
        ahead_by?: number;
        commits?: ReadonlyArray<{ sha?: string }>;
        files?: ReadonlyArray<{
          additions?: number;
          deletions?: number;
          filename: string;
          patch?: string;
          status?: string;
        }>;
      }>(
        "repo-read",
        "GET",
        `${repoPath}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`
      );
      const commits = data.commits ?? [];
      const lastSha = commits.at(-1)?.sha ?? "";
      return {
        aheadBy: data.ahead_by ?? 0,
        files: (data.files ?? []).map((file) => ({
          additions: file.additions ?? 0,
          deletions: file.deletions ?? 0,
          filename: file.filename,
          patch: file.patch ?? "",
          status: file.status ?? "modified",
        })),
        headSha: lastSha,
      };
    },

    async createDraftPullRequest(params: {
      readonly base: string;
      readonly body: string;
      readonly head: string;
      readonly title: string;
    }): Promise<GitHubPullRequest> {
      const data = await request<{
        base: { ref: string };
        body?: string | null;
        draft?: boolean;
        head: { ref: string; sha: string };
        html_url: string;
        number: number;
        state: string;
        title: string;
        user?: { login?: string };
      }>("repo-triage", "POST", `${repoPath}/pulls`, {
        base: params.base,
        body: params.body,
        draft: true,
        head: params.head,
        title: params.title,
      });
      return {
        authorLogin: data.user?.login ?? "",
        baseRef: data.base.ref,
        body: data.body ?? "",
        draft: Boolean(data.draft),
        headRef: data.head.ref,
        headSha: data.head.sha,
        htmlUrl: data.html_url,
        number: data.number,
        state: data.state,
        title: data.title,
      };
    },

    async createIssueComment(issueNumber: number, body: string): Promise<void> {
      await request(
        "repo-triage",
        "POST",
        `${repoPath}/issues/${issueNumber}/comments`,
        { body }
      );
    },

    async getBranchHead(branch: string): Promise<string | null> {
      const encoded = branch
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/");
      try {
        const data = await request<{ object?: { sha?: string } }>(
          "repo-read",
          "GET",
          `${repoPath}/git/ref/heads/${encoded}`
        );
        return data.object?.sha ?? null;
      } catch {
        return null;
      }
    },

    async getDefaultBranch(): Promise<string> {
      const data = await request<{ default_branch?: string }>(
        "repo-read",
        "GET",
        repoPath
      );
      return data.default_branch ?? "main";
    },

    async getFailedJobLogs(jobId: number): Promise<string | null> {
      const token = await mintToken(spec, "repo-read");
      const response = await fetchFn(
        `${API_BASE}${repoPath}/actions/jobs/${jobId}/logs`,
        {
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${token}`,
            "User-Agent": "eve-hardened-factory",
            "X-GitHub-Api-Version": "2022-11-28",
          },
          method: "GET",
        }
      );
      if (!response.ok) {
        return null;
      }
      const text = await response.text();
      return text.slice(-8000);
    },

    async getFileContent(path: string, ref: string): Promise<string | null> {
      try {
        const encoded = path
          .split("/")
          .map((seg) => encodeURIComponent(seg))
          .join("/");
        const data = await request<{ content?: string; encoding?: string }>(
          "repo-read",
          "GET",
          `${repoPath}/contents/${encoded}?ref=${encodeURIComponent(ref)}`
        );
        if (typeof data.content !== "string") {
          return null;
        }
        return data.encoding === "base64"
          ? Buffer.from(data.content.replace(/\s+/g, ""), "base64").toString(
              "utf8"
            )
          : data.content;
      } catch {
        return null;
      }
    },

    async getIssue(issueNumber: number): Promise<GitHubIssue> {
      const data = await request<{
        body?: string | null;
        labels?: ReadonlyArray<{ name?: string }>;
        number: number;
        state: string;
        title: string;
        user?: { login?: string };
      }>("repo-read", "GET", `${repoPath}/issues/${issueNumber}`);
      return {
        authorLogin: data.user?.login ?? "",
        body: data.body ?? "",
        labels: (data.labels ?? [])
          .map((label) => label.name ?? "")
          .filter((name) => name.length > 0),
        number: data.number,
        state: data.state,
        title: data.title,
      };
    },

    async getPullRequest(pullNumber: number): Promise<GitHubPullRequest> {
      const data = await request<{
        base: { ref: string };
        body?: string | null;
        draft?: boolean;
        head: { ref: string; sha: string };
        html_url: string;
        merged?: boolean;
        number: number;
        state: string;
        title: string;
        user?: { login?: string };
      }>("repo-read", "GET", `${repoPath}/pulls/${pullNumber}`);
      return {
        authorLogin: data.user?.login ?? "",
        baseRef: data.base.ref,
        body: data.body ?? "",
        draft: Boolean(data.draft),
        headRef: data.head.ref,
        headSha: data.head.sha,
        htmlUrl: data.html_url,
        merged: Boolean(data.merged),
        number: data.number,
        state: data.state,
        title: data.title,
      };
    },

    async listCheckRuns(ref: string): Promise<readonly GitHubCheckRun[]> {
      const data = await request<{
        check_runs?: ReadonlyArray<{
          conclusion?: string | null;
          html_url?: string;
          id: number;
          name: string;
          status: string;
        }>;
      }>(
        "repo-read",
        "GET",
        `${repoPath}/commits/${encodeURIComponent(ref)}/check-runs`
      );
      return (data.check_runs ?? []).map((run) => ({
        conclusion: run.conclusion ?? null,
        htmlUrl: run.html_url ?? "",
        id: run.id,
        name: run.name,
        status: run.status,
      }));
    },

    async listCheckRunsDetailed(
      ref: string
    ): Promise<readonly GitHubCheckRunDetailed[]> {
      const data = await request<{
        check_runs?: readonly GitHubCheckRunDetailed[];
      }>(
        "repo-read",
        "GET",
        `${repoPath}/commits/${encodeURIComponent(ref)}/check-runs?per_page=100`
      );
      return data.check_runs ?? [];
    },

    async listCommitStatuses(
      ref: string
    ): Promise<readonly GitHubCommitStatus[]> {
      const data = await request<{
        statuses?: readonly GitHubCommitStatus[];
      }>(
        "repo-read",
        "GET",
        `${repoPath}/commits/${encodeURIComponent(ref)}/status`
      );
      return data.statuses ?? [];
    },

    async listDeploymentStatuses(
      deploymentId: number
    ): Promise<readonly GitHubDeploymentStatus[]> {
      return await request<readonly GitHubDeploymentStatus[]>(
        "repo-read",
        "GET",
        `${repoPath}/deployments/${deploymentId}/statuses?per_page=5`
      );
    },

    async listDeployments(ref: string): Promise<readonly GitHubDeployment[]> {
      return await request<readonly GitHubDeployment[]>(
        "repo-read",
        "GET",
        `${repoPath}/deployments?sha=${encodeURIComponent(ref)}&per_page=30`
      );
    },

    async listIssueComments(
      issueNumber: number
    ): Promise<readonly GitHubIssueComment[]> {
      const data = await request<
        readonly {
          author_association?: string;
          body?: string | null;
          created_at?: string;
          user?: { login?: string; type?: string };
        }[]
      >(
        "repo-read",
        "GET",
        `${repoPath}/issues/${issueNumber}/comments?per_page=100`
      );
      return data.map((comment) => {
        const login = comment.user?.login ?? "";
        const isBot =
          comment.user?.type === "Bot" || login.toLowerCase().endsWith("[bot]");
        return {
          authorAssociation: comment.author_association ?? "NONE",
          authorLogin: login,
          body: comment.body ?? "",
          createdAt: comment.created_at ?? "",
          isBot,
        };
      });
    },

    async listLabels(): Promise<readonly GitHubLabel[]> {
      const data = await request<
        ReadonlyArray<{ description?: string | null; name: string }>
      >("repo-read", "GET", `${repoPath}/labels?per_page=100`);
      return data.map((label) => ({
        description: label.description ?? "",
        name: label.name,
      }));
    },

    async listPullRequestsForHead(
      branch: string
    ): Promise<readonly GitHubPullRequest[]> {
      const head = encodeURIComponent(`${spec.owner}:${branch}`);
      const data = await request<
        ReadonlyArray<{
          base: { ref: string };
          body?: string | null;
          draft?: boolean;
          head: { ref: string; sha: string };
          html_url: string;
          number: number;
          state: string;
          title: string;
          user?: { login?: string };
        }>
      >("repo-read", "GET", `${repoPath}/pulls?state=open&head=${head}`);
      return data.map((pr) => ({
        authorLogin: pr.user?.login ?? "",
        baseRef: pr.base.ref,
        body: pr.body ?? "",
        draft: Boolean(pr.draft),
        headRef: pr.head.ref,
        headSha: pr.head.sha,
        htmlUrl: pr.html_url,
        number: pr.number,
        state: pr.state,
        title: pr.title,
      }));
    },

    async listRepoTree(ref: string): Promise<readonly string[]> {
      const data = await request<{
        tree?: ReadonlyArray<{ path?: string; type?: string }>;
      }>(
        "repo-read",
        "GET",
        `${repoPath}/git/trees/${encodeURIComponent(ref)}?recursive=1`
      );
      return (data.tree ?? [])
        .filter(
          (entry) => entry.type === "blob" && typeof entry.path === "string"
        )
        .map((entry) => entry.path as string);
    },

    async searchIssues(
      query: string,
      limit = 10
    ): Promise<readonly GitHubIssueSummary[]> {
      const safeQuery = query
        .replace(/\b(?:repo|org|user|owner):\S+/gi, "")
        .trim();
      const q = encodeURIComponent(
        `repo:${spec.owner}/${spec.repo} is:issue ${safeQuery}`
      );
      const data = await request<{
        items?: ReadonlyArray<{ number: number; state: string; title: string }>;
      }>("repo-read", "GET", `/search/issues?q=${q}&per_page=${limit}`);
      return (data.items ?? []).map((item) => ({
        number: item.number,
        state: item.state,
        title: item.title,
      }));
    },
    spec,
  };
}

export type GitHubClient = ReturnType<typeof createGitHubClient>;
