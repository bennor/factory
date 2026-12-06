import type {
  CheckOutcome,
  PreviewState,
  RunCheck,
  RunChecks,
  RunPreview,
} from "./run-record.js";

/**
 * Pure parsers turning GitHub deployments, check runs, commit statuses, and
 * Vercel OIDC claims into safe dashboard links and summaries.
 */

const MAX_PREVIEWS = 10;
const MAX_CHECKS = 50;
const MAX_NOTE = 120;
const WHITESPACE = /\s+/g;
const TRAILING_SLASHES = /\/+$/;
const DASHBOARD_BASE_PATTERN =
  /^https:\/\/vercel\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const RUN_ID_PATTERN = /^wrun_[A-Za-z0-9]{8,64}$/;
const SKIPPED_DESCRIPTION = /^skipped\b/i;
const AGENT_RUNS_PATH = "/observability/agent-runs/";
const VERCEL_COMMENT_META = /^\[vc\]:\s*#[^:]+:([A-Za-z0-9+/=]+)/m;
const PREVIEW_LINK_PATTERN = /\[Preview\]\((https:\/\/[^)\s]+)\)/;

export interface GitHubDeploymentItem {
  readonly created_at?: string;
  readonly environment: string;
  readonly id: number;
}

export interface GitHubDeploymentStatusItem {
  readonly description?: string | null;
  readonly environment_url?: string | null;
  readonly log_url?: string | null;
  readonly state: string;
  readonly target_url?: string | null;
}

export interface GitHubCheckRunItem {
  readonly conclusion?: string | null;
  readonly html_url?: string | null;
  readonly name: string;
  readonly output?: { readonly title?: string | null } | null;
  readonly status: string;
}

export interface GitHubCommitStatusItem {
  readonly context: string;
  readonly description?: string | null;
  readonly state: string;
  readonly target_url?: string | null;
}

export function safeUrl(value: string | null | undefined): string | null {
  if (typeof value !== "string" || value === "") {
    return null;
  }
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:" ? value : null;
  } catch {
    return null;
  }
}

export function pickPreviewDeployments(
  deployments: readonly GitHubDeploymentItem[]
): GitHubDeploymentItem[] {
  const seen = new Set<string>();
  const picked: GitHubDeploymentItem[] = [];
  const sorted = [...deployments].sort(
    (a, b) =>
      (b.created_at ?? "").localeCompare(a.created_at ?? "") || b.id - a.id
  );
  for (const deployment of sorted) {
    if (
      deployment.environment.toLowerCase().startsWith("preview") &&
      !seen.has(deployment.environment)
    ) {
      seen.add(deployment.environment);
      picked.push(deployment);
    }
  }
  return picked.slice(0, MAX_PREVIEWS);
}

export function previewStateOf(
  state: string | undefined,
  description?: string | null
): PreviewState {
  switch (state) {
    case "success":
      return "ready";
    case "failure":
    case "error":
      return "failed";
    case "inactive":
      return SKIPPED_DESCRIPTION.test(description ?? "")
        ? "skipped"
        : "inactive";
    default:
      return "pending";
  }
}

export function previewFrom(
  deployment: GitHubDeploymentItem,
  status: GitHubDeploymentStatusItem | undefined
): RunPreview {
  return {
    inspectorUrl: safeUrl(status?.log_url) ?? safeUrl(status?.target_url),
    name: deployment.environment,
    state: previewStateOf(status?.state, status?.description),
    url: safeUrl(status?.environment_url),
  };
}

interface VercelCommentProject {
  readonly inspectorUrl?: unknown;
  readonly name?: unknown;
  readonly nextCommitStatus?: unknown;
  readonly previewUrl?: unknown;
}

function normalizeHttpsUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return safeUrl(trimmed);
  }
  return safeUrl(`https://${trimmed}`);
}

function vercelStatusToPreviewState(status: unknown): PreviewState {
  if (typeof status !== "string") {
    return "ready";
  }
  const upper = status.toUpperCase();
  if (upper === "DEPLOYED" || upper === "READY") {
    return "ready";
  }
  if (upper === "FAILED" || upper === "ERROR" || upper === "CANCELED") {
    return "failed";
  }
  if (upper === "IGNORED" || upper === "SKIPPED") {
    return "skipped";
  }
  return "pending";
}

/**
 * Fallback preview extractor reading `vercel[bot]` pull request comments when
 * GitHub Deployments are disabled on a team.
 */
export function parseVercelPreviewComments(
  comments: readonly {
    readonly authorLogin: string;
    readonly body: string;
    readonly isBot: boolean;
  }[]
): RunPreview[] {
  const vercelComments = comments.filter(
    (c) => c.isBot && c.authorLogin.toLowerCase() === "vercel[bot]"
  );
  const latest = vercelComments.at(-1);
  if (!latest) {
    return [];
  }

  const metaMatch: RegExpExecArray | null = VERCEL_COMMENT_META.exec(
    latest.body
  );
  const encodedPayload = metaMatch ? metaMatch[1] : undefined;
  if (encodedPayload) {
    try {
      const decoded = JSON.parse(
        Buffer.from(encodedPayload, "base64").toString("utf8")
      ) as { readonly projects?: readonly VercelCommentProject[] };
      if (Array.isArray(decoded.projects) && decoded.projects.length > 0) {
        return decoded.projects
          .map((project): RunPreview | null => {
            const url = normalizeHttpsUrl(project.previewUrl);
            const inspectorUrl = normalizeHttpsUrl(project.inspectorUrl);
            if (!(url || inspectorUrl)) {
              return null;
            }
            const name =
              typeof project.name === "string" && project.name.trim() !== ""
                ? `Preview – ${project.name.trim()}`
                : "Preview";
            return {
              inspectorUrl,
              name,
              state: vercelStatusToPreviewState(project.nextCommitStatus),
              url,
            };
          })
          .filter((entry): entry is RunPreview => entry !== null)
          .slice(0, MAX_PREVIEWS);
      }
    } catch {
      // Fall through to markdown link parsing.
    }
  }

  const linkMatch: RegExpExecArray | null = PREVIEW_LINK_PATTERN.exec(
    latest.body
  );
  const url = safeUrl(linkMatch ? linkMatch[1] : null);
  return url
    ? [{ inspectorUrl: null, name: "Preview", state: "ready", url }]
    : [];
}

/**
 * Fallback preview extractor from Vercel GitHub commit statuses when neither
 * GitHub Deployments nor a `vercel[bot]` comment is available.
 */
export function previewsFromCommitStatuses(
  statuses: readonly GitHubCommitStatusItem[]
): RunPreview[] {
  return statuses
    .filter((s) => s.context.toLowerCase().startsWith("vercel"))
    .map((s): RunPreview => {
      let state: PreviewState = "pending";
      if (s.state === "success") {
        state = "ready";
      } else if (s.state === "failure" || s.state === "error") {
        state = "failed";
      }
      return {
        inspectorUrl: safeUrl(s.target_url),
        name: s.context,
        state,
        url: safeUrl(s.target_url),
      };
    })
    .slice(0, MAX_PREVIEWS);
}

const PASSING_CONCLUSIONS = new Set(["success", "neutral", "skipped"]);
const OUTCOME_ORDER: Readonly<Record<CheckOutcome, number>> = {
  failed: 0,
  passed: 1,
  pending: 2,
};

function noteOf(name: string, text: string | null | undefined): string | null {
  if (typeof text !== "string") {
    return null;
  }
  const line = text.replace(WHITESPACE, " ").trim();
  if (line === "" || line.toLowerCase() === name.trim().toLowerCase()) {
    return null;
  }
  return line.length > MAX_NOTE ? `${line.slice(0, MAX_NOTE - 1)}…` : line;
}

function outcomeOfRun(run: GitHubCheckRunItem): CheckOutcome {
  if (run.status !== "completed") {
    return "pending";
  }
  return PASSING_CONCLUSIONS.has(run.conclusion ?? "") ? "passed" : "failed";
}

function outcomeOfStatus(state: string): CheckOutcome {
  if (state === "success") {
    return "passed";
  }
  if (state === "failure" || state === "error") {
    return "failed";
  }
  return "pending";
}

export function summariseChecks(
  runs: readonly GitHubCheckRunItem[],
  statuses: readonly GitHubCommitStatusItem[]
): RunChecks {
  const entries: RunCheck[] = [
    ...runs.map((run): RunCheck => {
      const outcome = outcomeOfRun(run);
      return {
        name: run.name,
        note: noteOf(run.name, run.output?.title),
        outcome,
        running: outcome === "pending" && run.status !== "queued",
        url: safeUrl(run.html_url),
      };
    }),
    ...statuses
      .filter((s) => !s.context.toLowerCase().startsWith("vercel"))
      .map((s): RunCheck => {
        const outcome = outcomeOfStatus(s.state);
        return {
          name: s.context,
          note: noteOf(s.context, s.description),
          outcome,
          running: outcome === "pending",
          url: safeUrl(s.target_url),
        };
      }),
  ];

  const items = [...entries]
    .sort((a, b) => OUTCOME_ORDER[a.outcome] - OUTCOME_ORDER[b.outcome])
    .slice(0, MAX_CHECKS);

  const failed = entries.filter((e) => e.outcome === "failed").length;
  const pending = entries.filter((e) => e.outcome === "pending").length;
  const passed = entries.filter((e) => e.outcome === "passed").length;
  let state: RunChecks["state"] = "passing";
  if (entries.length === 0) {
    state = "none";
  } else if (failed > 0) {
    state = "failing";
  } else if (pending > 0) {
    state = "pending";
  }
  return { failed, items, passed, pending, state, total: entries.length };
}

export function parseDashboardBase(value: string | undefined): string | null {
  const trimmed = (value ?? "").trim().replace(TRAILING_SLASHES, "");
  return DASHBOARD_BASE_PATTERN.test(trimmed) ? trimmed : null;
}

export function dashboardBaseFromToken(token: string): string | null {
  const [, payload] = token.split(".");
  if (!payload) {
    return null;
  }
  try {
    const claims: unknown = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    );
    if (claims === null || typeof claims !== "object") {
      return null;
    }
    const { owner, project } = claims as Record<string, unknown>;
    return typeof owner === "string" && typeof project === "string"
      ? parseDashboardBase(`https://vercel.com/${owner}/${project}`)
      : null;
  } catch {
    return null;
  }
}

export function buildRunUrl(
  base: string | undefined,
  sessionId: string,
  vercelEnv: string | undefined
): string | null {
  const project = parseDashboardBase(base);
  if (
    project === null ||
    (vercelEnv !== "production" && vercelEnv !== "preview") ||
    !RUN_ID_PATTERN.test(sessionId)
  ) {
    return null;
  }
  return `${project}${AGENT_RUNS_PATH}${sessionId}`;
}
