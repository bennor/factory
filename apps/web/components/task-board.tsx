"use client";

import Link from "next/link";
import {
  type ChangeEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import type {
  RunRecord,
  RunStatus,
} from "../../../agent/lib/factory/run-record.js";
import {
  groupRunsByIssue,
  taskTypeLabel,
  type WorkItem,
} from "../lib/work-items.js";
import { PipelineBar } from "./pipeline-bar.js";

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

const GROUP_OPTIONS: readonly {
  readonly id: GroupMode;
  readonly label: string;
}[] = [
  { id: "status", label: "Status" },
  { id: "repo", label: "Repository" },
  { id: "type", label: "Type" },
  { id: "none", label: "All" },
];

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
  item: WorkItem,
  groupBy: Exclude<GroupMode, "none">
): { readonly key: string; readonly label: string; readonly order: number } {
  if (groupBy === "status") {
    const { label, order } = STATUS_META[item.latest.status];
    return { key: label, label, order };
  }
  if (groupBy === "repo") {
    return { key: item.repo, label: item.repo, order: 0 };
  }
  const type = taskTypeLabel(item.latest);
  return { key: type, label: type, order: 0 };
}

function WorkItemRow({ item }: { readonly item: WorkItem }) {
  const [expanded, setExpanded] = useState(false);
  const { latest, runs } = item;
  const meta = STATUS_META[latest.status];
  const previewUrl = firstReadyPreviewUrl(latest);
  const sha = latest.diffGate?.headSha
    ? latest.diffGate.headSha.slice(0, 7)
    : null;
  const details = [
    item.repo,
    taskTypeLabel(latest),
    latest.triage?.priority ?? null,
    latest.triage?.complexity ?? null,
    sha,
  ].filter(Boolean);

  const toggleExpanded = useCallback(() => {
    setExpanded((prev) => !prev);
  }, []);

  const totalRuns = runs.length;

  return (
    <article className="vbg-custom-item">
      <div className="vbg-custom-item-row">
        <div className="vbg-custom-item-main">
          <div className="vbg-custom-item-headline">
            <span className="vbg-custom-issue-num vbg-mono">
              #{item.issueNumber}
            </span>
            <Link className="vbg-custom-task-title" href={`/runs/${latest.id}`}>
              {item.issueTitle}
            </Link>
          </div>
          <div className="vbg-custom-meta-row vbg-mono">
            <span>{details.join(" · ")}</span>
          </div>
          <PipelineBar compact run={latest} />
        </div>

        <div className="vbg-custom-item-status-col">
          <span className="vbg-custom-status">
            <span aria-hidden="true" className={`vbg-custom-dot ${meta.dot}`} />
            {meta.label}
          </span>
          <span className="vbg-custom-subline vbg-mono">
            stage {latest.stage}
            {latest.passes > 0 ? ` · pass ${latest.passes}` : ""}
            {latest.screenshots.length > 0
              ? ` · ${latest.screenshots.length} ${latest.screenshots.length === 1 ? "screenshot" : "screenshots"}`
              : ""}
          </span>
          {totalRuns > 1 ? (
            <button
              aria-expanded={expanded}
              className="vbg-custom-history-btn"
              onClick={toggleExpanded}
              type="button"
            >
              {expanded
                ? `Hide ${totalRuns} runs`
                : `${totalRuns} runs · showing latest`}
            </button>
          ) : null}
        </div>

        <div className="vbg-custom-item-actions-col">
          <div className="vbg-custom-links">
            <a
              className="vbg-custom-link"
              href={item.issueUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              Issue ↗
            </a>
            {latest.pr ? (
              <a
                className="vbg-custom-link"
                href={latest.pr.url}
                rel="noopener noreferrer"
                target="_blank"
              >
                PR #{latest.pr.number} ↗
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
            {latest.runUrl ? (
              <a
                className="vbg-custom-link"
                href={latest.runUrl}
                rel="noopener noreferrer"
                target="_blank"
              >
                Agent Run ↗
              </a>
            ) : null}
          </div>
          <span className="vbg-custom-subline vbg-mono vbg-numeric">
            Updated {formatShortTime(latest.updatedAt)}
          </span>
        </div>
      </div>

      {expanded && totalRuns > 1 ? (
        <div className="vbg-custom-history">
          <ul className="vbg-custom-history-list">
            {runs.map((run, index) => {
              const attemptNum = totalRuns - index;
              const runMeta = STATUS_META[run.status];
              const isLatest = index === 0;
              let runSuffix = "";
              if (isLatest) {
                runSuffix =
                  run.status === "running" ? " (Active · Latest)" : " (Latest)";
              }
              return (
                <li
                  className={
                    isLatest
                      ? "vbg-custom-history-row vbg-custom-history-latest"
                      : "vbg-custom-history-row"
                  }
                  key={run.id}
                >
                  <Link className="vbg-custom-link" href={`/runs/${run.id}`}>
                    Run {attemptNum}
                    {runSuffix}
                  </Link>
                  <span className="vbg-custom-status">
                    <span
                      aria-hidden="true"
                      className={`vbg-custom-dot ${runMeta.dot}`}
                    />
                    {runMeta.label} · {run.stage}
                  </span>
                  <span className="vbg-mono vbg-numeric">
                    {formatShortTime(run.updatedAt)}
                  </span>
                  <span className="vbg-custom-links">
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
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </article>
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

  const handleGroupClick = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      const next = event.currentTarget.dataset.group as GroupMode | undefined;
      if (next) {
        setGroupBy(next);
      }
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
    }, 10_000);
    return () => clearInterval(timer);
  }, [refresh]);

  const allItems = useMemo(() => groupRunsByIssue(runs), [runs]);

  const repoCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const repo of allowedRepos) {
      counts.set(repo, 0);
    }
    for (const item of allItems) {
      counts.set(item.repo, (counts.get(item.repo) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [allowedRepos, allItems]);

  const typeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of allItems) {
      set.add(taskTypeLabel(item.latest));
    }
    return [...set].sort();
  }, [allItems]);

  const filteredItems = useMemo(
    () =>
      allItems.filter((item) => {
        if (repoFilter !== "all" && item.repo !== repoFilter) {
          return false;
        }
        if (typeFilter !== "all" && taskTypeLabel(item.latest) !== typeFilter) {
          return false;
        }
        return true;
      }),
    [allItems, repoFilter, typeFilter]
  );

  const stats = useMemo(() => {
    let active = 0;
    let awaiting = 0;
    let completed = 0;
    let totalRuns = 0;
    for (const item of filteredItems) {
      totalRuns += item.runs.length;
      const { status } = item.latest;
      if (status === "running") {
        active += 1;
      } else if (
        status === "awaiting_review" ||
        status === "needs_clarification"
      ) {
        awaiting += 1;
      } else if (status === "completed") {
        completed += 1;
      }
    }
    return {
      active,
      awaiting,
      completed,
      issues: filteredItems.length,
      totalRuns,
    };
  }, [filteredItems]);

  const groups = useMemo(() => {
    if (groupBy === "none") {
      return [{ items: filteredItems, key: "all", label: "All work items" }];
    }
    const buckets = new Map<
      string,
      {
        readonly items: WorkItem[];
        readonly label: string;
        readonly order: number;
      }
    >();
    for (const item of filteredItems) {
      const { key, label, order } = groupMetaFor(item, groupBy);
      const existing = buckets.get(key);
      if (existing) {
        existing.items.push(item);
      } else {
        buckets.set(key, { items: [item], label, order });
      }
    }
    return [...buckets.entries()]
      .sort((a, b) => a[1].order - b[1].order || a[0].localeCompare(b[0]))
      .map(([key, value]) => ({ items: value.items, key, label: value.label }));
  }, [filteredItems, groupBy]);

  return (
    <div className="vbg-stack">
      <section className="vbg-custom-opening">
        <div className="vbg-reading vbg-flow">
          <h1 className="vbg-title">Factory</h1>
          <p className="vbg-lede">
            GitHub issues processed into signed draft pull requests, preview
            deployments, and Agent Runs traces.
          </p>
        </div>
        <aside
          aria-label="Allowlisted repositories"
          className="vbg-custom-repo-panel"
        >
          <span className="vbg-label">Allowlisted repositories</span>
          <ul className="vbg-custom-repo-list">
            {repoCounts.map(([repo, count]) => (
              <li className="vbg-custom-repo-row" key={repo}>
                <a
                  className="vbg-custom-link vbg-mono"
                  href={`https://github.com/${repo}`}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {repo} ↗
                </a>
                <span className="vbg-meta vbg-numeric">
                  {count} {count === 1 ? "issue" : "issues"}
                </span>
              </li>
            ))}
          </ul>
        </aside>
      </section>

      <div className="vbg-stat-strip">
        <div className="vbg-stat">
          <p className="vbg-stat-label">Work items</p>
          <p className="vbg-stat-value vbg-numeric">{stats.issues}</p>
          <p className="vbg-stat-detail">
            {isMock
              ? "Mock dataset"
              : `${stats.totalRuns} total ${stats.totalRuns === 1 ? "run" : "runs"}`}
          </p>
        </div>
        <div className="vbg-stat">
          <p className="vbg-stat-label">Active</p>
          <p className="vbg-stat-value vbg-numeric">{stats.active}</p>
          <p className="vbg-stat-detail">Running in pipeline now</p>
        </div>
        <div className="vbg-stat">
          <p className="vbg-stat-label">Awaiting human review</p>
          <p className="vbg-stat-value vbg-numeric">{stats.awaiting}</p>
          <p className="vbg-stat-detail">Draft PR or clarification open</p>
        </div>
        <div className="vbg-stat">
          <p className="vbg-stat-label">Completed</p>
          <p className="vbg-stat-value vbg-numeric">{stats.completed}</p>
          <p className="vbg-stat-detail">Merged, closed, or resolved</p>
        </div>
      </div>

      <section aria-label="Task filters" className="vbg-custom-controls">
        <div className="vbg-custom-filter-group">
          <fieldset
            aria-label="Group work items by"
            className="vbg-custom-segmented"
          >
            {GROUP_OPTIONS.map((option) => (
              <button
                aria-pressed={groupBy === option.id}
                className={
                  groupBy === option.id
                    ? "vbg-custom-seg-btn vbg-custom-seg-btn-active"
                    : "vbg-custom-seg-btn"
                }
                data-group={option.id}
                key={option.id}
                onClick={handleGroupClick}
                type="button"
              >
                {option.label}
              </button>
            ))}
          </fieldset>

          <select
            aria-label="Filter by repository"
            className="vbg-custom-select"
            onChange={handleRepoChange}
            value={repoFilter}
          >
            <option value="all">All repositories</option>
            {repoCounts.map(([repo]) => (
              <option key={repo} value={repo}>
                {repo}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by task type"
            className="vbg-custom-select"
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

        <button
          className="vbg-custom-action-btn"
          disabled={refreshing}
          onClick={handleRefreshClick}
          type="button"
        >
          {refreshing ? "Refreshing..." : "Refresh"}
        </button>
      </section>

      {filteredItems.length === 0 ? (
        <div className="vbg-custom-empty vbg-reading vbg-flow">
          <h2 className="vbg-heading-20">No tasks yet</h2>
          <p>
            Apply the <code className="vbg-mono">factory</code> label to an
            issue in an allowlisted repository to start a run. Each issue
            appears here with its latest run, pipeline progress, GitHub links,
            preview deployment, and Agent Runs trace.
          </p>
        </div>
      ) : (
        groups.map((group) => (
          <section className="vbg-section" key={group.key}>
            <div className="vbg-custom-group-header">
              <h2 className="vbg-heading-20">{group.label}</h2>
              <span className="vbg-custom-group-count">
                {group.items.length}{" "}
                {group.items.length === 1 ? "issue" : "issues"}
              </span>
            </div>
            <div className="vbg-custom-ledger">
              {group.items.map((item) => (
                <WorkItemRow item={item} key={item.key} />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
