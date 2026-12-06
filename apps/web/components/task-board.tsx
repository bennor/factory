"use client";

import Link from "next/link";
import {
  type ChangeEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import type {
  RunRecord,
  RunStatus,
} from "../../../agent/lib/factory/run-record.js";

type GroupMode = "status" | "repo" | "type" | "none";

const STATUS_META: Readonly<
  Record<
    RunStatus,
    { readonly dot: string; readonly label: string; readonly order: number }
  >
> = {
  awaiting_review: {
    dot: "vbg-custom-dot-review",
    label: "Awaiting review",
    order: 1,
  },
  completed: {
    dot: "vbg-custom-dot-success",
    label: "Completed",
    order: 3,
  },
  exhausted: {
    dot: "vbg-custom-dot-error",
    label: "Needs attention",
    order: 4,
  },
  failed: {
    dot: "vbg-custom-dot-error",
    label: "Failed",
    order: 5,
  },
  needs_clarification: {
    dot: "vbg-custom-dot-review",
    label: "Needs clarification",
    order: 2,
  },
  rejected: {
    dot: "vbg-custom-dot-error",
    label: "Rejected",
    order: 6,
  },
  running: {
    dot: "vbg-custom-dot-active",
    label: "Active",
    order: 0,
  },
};

function taskTypeLabel(run: RunRecord): string {
  if (run.mode === "ci_fix") {
    return "ci_fix";
  }
  return run.triage?.type ?? "untriaged";
}

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString("en-AU", {
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
    minute: "2-digit",
    month: "short",
  });
}

function firstReadyPreviewUrl(run: RunRecord): string | null {
  const ready = run.previews?.find((p) => p.state === "ready" && p.url);
  if (ready?.url) {
    return ready.url;
  }
  return run.previews?.find((p) => p.url)?.url ?? null;
}

function groupMetaFor(
  run: RunRecord,
  groupBy: Exclude<GroupMode, "none">
): { readonly key: string; readonly label: string; readonly order: number } {
  if (groupBy === "status") {
    const { label, order } = STATUS_META[run.status];
    return { key: label, label, order };
  }
  if (groupBy === "repo") {
    return { key: run.repo, label: run.repo, order: 0 };
  }
  const type = taskTypeLabel(run);
  return { key: type, label: type, order: 0 };
}

function TaskRow({ run }: { readonly run: RunRecord }) {
  const meta = STATUS_META[run.status];
  const previewUrl = firstReadyPreviewUrl(run);
  const sha = run.diffGate?.headSha ? run.diffGate.headSha.slice(0, 7) : null;
  const stageParts = [
    `stage ${run.stage}`,
    run.passes > 0 ? `pass ${run.passes}` : null,
    sha,
  ].filter(Boolean);

  return (
    <tr>
      <td>
        <Link className="vbg-custom-task-title" href={`/runs/${run.id}`}>
          #{run.issueNumber} {run.issueTitle}
        </Link>
        <span className="vbg-custom-subline vbg-mono">
          {run.repo} · {run.branch}
        </span>
      </td>
      <td>
        <span>{taskTypeLabel(run)}</span>
        {run.triage ? (
          <span className="vbg-custom-subline">
            {run.triage.priority} · {run.triage.complexity}
          </span>
        ) : null}
      </td>
      <td>
        <span className="vbg-custom-status">
          <span aria-hidden="true" className={`vbg-custom-dot ${meta.dot}`} />
          {meta.label}
        </span>
        <span className="vbg-custom-subline vbg-mono">
          {stageParts.join(" · ")}
        </span>
      </td>
      <td>
        <div className="vbg-custom-links">
          <a
            className="vbg-custom-link"
            href={run.issueUrl}
            rel="noopener noreferrer"
            target="_blank"
          >
            Issue ↗
          </a>
          {run.pr ? (
            <a
              className="vbg-custom-link"
              href={run.pr.url}
              rel="noopener noreferrer"
              target="_blank"
            >
              PR #{run.pr.number} ↗
            </a>
          ) : null}
          {previewUrl ? (
            <a
              className="vbg-custom-link"
              href={previewUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              Preview ↗
            </a>
          ) : null}
          {run.runUrl ? (
            <a
              className="vbg-custom-link"
              href={run.runUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              Agent Run ↗
            </a>
          ) : null}
        </div>
      </td>
      <td className="vbg-mono vbg-numeric">{formatShortTime(run.updatedAt)}</td>
    </tr>
  );
}

export function TaskBoard({
  allowedRepos,
  initialRuns,
  isMock,
}: {
  readonly allowedRepos: readonly string[];
  readonly initialRuns: readonly RunRecord[];
  readonly isMock: boolean;
}) {
  const [runs, setRuns] = useState<readonly RunRecord[]>(initialRuns);
  const [groupBy, setGroupBy] = useState<GroupMode>("status");
  const [repoFilter, setRepoFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const response = await fetch("/api/runs", { cache: "no-store" });
      if (response.ok) {
        const payload = (await response.json()) as {
          readonly runs?: readonly RunRecord[];
        };
        if (payload.runs) {
          setRuns(payload.runs);
        }
      }
    } finally {
      setRefreshing(false);
    }
  }, []);

  const handleGroupChange = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      setGroupBy(event.target.value as GroupMode);
    },
    []
  );

  const handleRepoChange = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      setRepoFilter(event.target.value);
    },
    []
  );

  const handleTypeChange = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      setTypeFilter(event.target.value);
    },
    []
  );

  const handleRefreshClick = useCallback(() => {
    refresh().catch(() => undefined);
  }, [refresh]);

  useEffect(() => {
    const timer = setInterval(() => {
      refresh().catch(() => undefined);
    }, 15_000);
    return () => clearInterval(timer);
  }, [refresh]);

  const repoOptions = useMemo(() => {
    const set = new Set<string>(allowedRepos);
    for (const run of runs) {
      set.add(run.repo);
    }
    return [...set].sort();
  }, [allowedRepos, runs]);

  const typeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const run of runs) {
      set.add(taskTypeLabel(run));
    }
    return [...set].sort();
  }, [runs]);

  const filteredRuns = useMemo(
    () =>
      runs.filter((run) => {
        if (repoFilter !== "all" && run.repo !== repoFilter) {
          return false;
        }
        if (typeFilter !== "all" && taskTypeLabel(run) !== typeFilter) {
          return false;
        }
        return true;
      }),
    [runs, repoFilter, typeFilter]
  );

  const counts = useMemo(() => {
    let active = 0;
    let awaiting = 0;
    let completed = 0;
    for (const run of filteredRuns) {
      if (run.status === "running") {
        active += 1;
      } else if (
        run.status === "awaiting_review" ||
        run.status === "needs_clarification"
      ) {
        awaiting += 1;
      } else if (run.status === "completed") {
        completed += 1;
      }
    }
    return { active, awaiting, completed, total: filteredRuns.length };
  }, [filteredRuns]);

  const groups = useMemo(() => {
    if (groupBy === "none") {
      return [{ items: filteredRuns, key: "all", label: "All tasks" }];
    }
    const buckets = new Map<
      string,
      {
        readonly items: RunRecord[];
        readonly label: string;
        readonly order: number;
      }
    >();
    for (const run of filteredRuns) {
      const { key, label, order } = groupMetaFor(run, groupBy);
      const existing = buckets.get(key);
      if (existing) {
        existing.items.push(run);
      } else {
        buckets.set(key, { items: [run], label, order });
      }
    }
    return [...buckets.entries()]
      .sort((a, b) => a[1].order - b[1].order || a[0].localeCompare(b[0]))
      .map(([key, value]) => ({ items: value.items, key, label: value.label }));
  }, [filteredRuns, groupBy]);

  return (
    <div className="vbg-stack">
      <div className="vbg-stat-strip">
        <div className="vbg-stat">
          <p className="vbg-stat-label">Total tasks</p>
          <p className="vbg-stat-value vbg-numeric">{counts.total}</p>
          <p className="vbg-stat-detail">
            {isMock
              ? "Mock dataset"
              : `${repoOptions.length} allowlisted ${repoOptions.length === 1 ? "repository" : "repositories"}`}
          </p>
        </div>
        <div className="vbg-stat">
          <p className="vbg-stat-label">Active</p>
          <p className="vbg-stat-value vbg-numeric">{counts.active}</p>
          <p className="vbg-stat-detail">In pipeline right now</p>
        </div>
        <div className="vbg-stat">
          <p className="vbg-stat-label">Awaiting human review</p>
          <p className="vbg-stat-value vbg-numeric">{counts.awaiting}</p>
          <p className="vbg-stat-detail">Draft PR or clarification open</p>
        </div>
        <div className="vbg-stat">
          <p className="vbg-stat-label">Completed</p>
          <p className="vbg-stat-value vbg-numeric">{counts.completed}</p>
          <p className="vbg-stat-detail">Merged, closed, or resolved</p>
        </div>
      </div>

      {allowedRepos.length > 0 ? (
        <section
          aria-label="Allowlisted repositories"
          className="vbg-custom-repos"
        >
          <span className="vbg-label">Allowlisted repositories</span>
          <div className="vbg-custom-links">
            {allowedRepos.map((repo) => (
              <a
                className="vbg-custom-link vbg-mono"
                href={`https://github.com/${repo}`}
                key={repo}
                rel="noopener noreferrer"
                target="_blank"
              >
                {repo} ↗
              </a>
            ))}
          </div>
        </section>
      ) : null}

      <section aria-label="Task filters" className="vbg-custom-controls">
        <div className="vbg-custom-filter-group">
          <div className="vbg-custom-control">
            <label htmlFor="group-by">Break down by</label>
            <select
              className="vbg-custom-select"
              id="group-by"
              onChange={handleGroupChange}
              value={groupBy}
            >
              <option value="status">Status</option>
              <option value="repo">Repository</option>
              <option value="type">Task type</option>
              <option value="none">No grouping</option>
            </select>
          </div>
          <div className="vbg-custom-control">
            <label htmlFor="repo-filter">Repository</label>
            <select
              className="vbg-custom-select"
              id="repo-filter"
              onChange={handleRepoChange}
              value={repoFilter}
            >
              <option value="all">All repositories</option>
              {repoOptions.map((repo) => (
                <option key={repo} value={repo}>
                  {repo}
                </option>
              ))}
            </select>
          </div>
          <div className="vbg-custom-control">
            <label htmlFor="type-filter">Task type</label>
            <select
              className="vbg-custom-select"
              id="type-filter"
              onChange={handleTypeChange}
              value={typeFilter}
            >
              <option value="all">All types</option>
              {typeOptions.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>
        </div>
        <button
          className="vbg-custom-action-btn"
          disabled={refreshing}
          onClick={handleRefreshClick}
          type="button"
        >
          {refreshing ? "Refreshing..." : "Refresh"}
        </button>
      </section>

      {filteredRuns.length === 0 ? (
        <div className="vbg-custom-empty vbg-reading vbg-flow">
          <h2 className="vbg-heading-20">No tasks yet</h2>
          <p>
            Apply the <code className="vbg-mono">factory</code> label to an
            issue in an allowlisted repository to start a run. Each run appears
            here with its task type, pipeline stage, GitHub links, preview
            deployment, and Vercel Agent Run trace.
          </p>
        </div>
      ) : (
        groups.map((group) => (
          <section className="vbg-section" key={group.key}>
            <div className="vbg-custom-group-header">
              <h2 className="vbg-heading-20">{group.label}</h2>
              <span className="vbg-custom-group-count">
                {group.items.length}{" "}
                {group.items.length === 1 ? "task" : "tasks"}
              </span>
            </div>
            <div className="vbg-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Task</th>
                    <th scope="col">Type</th>
                    <th scope="col">Status and stage</th>
                    <th scope="col">Links</th>
                    <th scope="col">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {group.items.map((run) => (
                    <TaskRow key={run.id} run={run} />
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))
      )}
    </div>
  );
}
