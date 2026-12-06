import { del, get, list, put } from "@vercel/blob";
import {
  applyRunPatch,
  isSafeRunId,
  mergeStationRunLists,
  type RunRecord,
  type RunRecordPatch,
  type RunStationEntry,
  sortStationRuns,
} from "./run-record.js";

/**
 * Durable private Vercel Blob storage for factory run records under
 * `factory-runs/<runId>.json`, isolated per-subagent session records under
 * `factory-stations/<runId>/<stationSessionId>.json`, and root-session reverse
 * lookups under `factory-sessions/<rootSessionId>.json`.
 *
 * Every Blob read passes `useCache: false` so overwrites never read stale CDN
 * snapshots, and subagent hooks write to their own isolated blobs so they never
 * contend with sequential workflow updates.
 */

export const RUNS_PREFIX = "factory-runs/";
export const SESSIONS_PREFIX = "factory-sessions/";
export const STATIONS_PREFIX = "factory-stations/";
const MAX_LIST_PAGES = 20;

const memoryRuns = new Map<string, RunRecord>();
const memorySessions = new Map<string, string>();
const memoryStations = new Map<string, Map<string, RunStationEntry>>();

const useBlobStorage = (): boolean =>
  Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.VERCEL);

const runKey = (id: string): string => {
  if (!isSafeRunId(id)) {
    throw new Error(`Invalid run id '${id}'.`);
  }
  return `${RUNS_PREFIX}${id}.json`;
};

const sessionIndexKey = (rootSessionId: string): string => {
  if (!isSafeRunId(rootSessionId)) {
    throw new Error(`Invalid session id '${rootSessionId}'.`);
  }
  return `${SESSIONS_PREFIX}${rootSessionId}.json`;
};

const stationKey = (runId: string, stationSessionId: string): string => {
  if (!(isSafeRunId(runId) && isSafeRunId(stationSessionId))) {
    throw new Error(`Invalid station key ('${runId}', '${stationSessionId}').`);
  }
  return `${STATIONS_PREFIX}${runId}/${stationSessionId}.json`;
};

/** Record the mapping from root Eve session id to workflow run id for child hooks. */
export async function writeSessionRunIndex(
  rootSessionId: string,
  runId: string
): Promise<void> {
  if (!(isSafeRunId(rootSessionId) && isSafeRunId(runId))) {
    return;
  }
  memorySessions.set(rootSessionId, runId);
  if (!useBlobStorage()) {
    return;
  }
  await put(sessionIndexKey(rootSessionId), JSON.stringify({ runId }), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
  });
}

/** Resolve the workflow run id associated with a root Eve session id. */
export async function readRunIdForSession(
  rootSessionId: string
): Promise<string | null> {
  if (!isSafeRunId(rootSessionId)) {
    return null;
  }
  const cached = memorySessions.get(rootSessionId);
  if (cached) {
    return cached;
  }
  if (!useBlobStorage()) {
    return null;
  }
  try {
    const result = await get(sessionIndexKey(rootSessionId), {
      access: "private",
      useCache: false,
    });
    if (!result?.stream) {
      return null;
    }
    const parsed = JSON.parse(await new Response(result.stream).text()) as {
      readonly runId?: string;
    };
    if (typeof parsed.runId === "string" && isSafeRunId(parsed.runId)) {
      memorySessions.set(rootSessionId, parsed.runId);
      return parsed.runId;
    }
    return null;
  } catch {
    return null;
  }
}

function combineStationEntry(
  previous: RunStationEntry | undefined,
  incoming: RunStationEntry
): RunStationEntry {
  if (!previous) {
    return incoming;
  }
  const done =
    previous.status === "completed" || incoming.status === "completed";
  return {
    ...previous,
    ...incoming,
    completedAt: done
      ? (previous.completedAt ?? incoming.completedAt)
      : incoming.completedAt,
    model: incoming.model ?? previous.model,
    runUrl: incoming.runUrl ?? previous.runUrl,
    startedAt:
      previous.startedAt.localeCompare(incoming.startedAt) <= 0
        ? previous.startedAt
        : incoming.startedAt,
    status: done ? "completed" : "running",
  };
}

/** Write or update a single isolated subagent station run entry. */
export async function writeStationRun(
  runId: string,
  entry: RunStationEntry
): Promise<void> {
  if (!(isSafeRunId(runId) && isSafeRunId(entry.sessionId))) {
    return;
  }
  let bucket = memoryStations.get(runId);
  if (!bucket) {
    bucket = new Map<string, RunStationEntry>();
    memoryStations.set(runId, bucket);
  }
  let merged = combineStationEntry(bucket.get(entry.sessionId), entry);

  if (!useBlobStorage()) {
    bucket.set(entry.sessionId, merged);
    return;
  }

  try {
    const prevRes = await get(stationKey(runId, entry.sessionId), {
      access: "private",
      useCache: false,
    });
    if (prevRes?.stream) {
      const prev = JSON.parse(
        await new Response(prevRes.stream).text()
      ) as RunStationEntry;
      merged = combineStationEntry(prev, entry);
    }
  } catch {
    // First write for this station session.
  }

  bucket.set(entry.sessionId, merged);
  await put(stationKey(runId, entry.sessionId), JSON.stringify(merged), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
  });
}

/** Read all isolated subagent station runs for a workflow run. */
export async function listStationRuns(
  runId: string
): Promise<readonly RunStationEntry[]> {
  if (!isSafeRunId(runId)) {
    return [];
  }
  if (!useBlobStorage()) {
    const bucket = memoryStations.get(runId);
    return bucket ? sortStationRuns([...bucket.values()]) : [];
  }

  try {
    const res = await list({
      limit: 50,
      prefix: `${STATIONS_PREFIX}${runId}/`,
    });
    const loaded = await Promise.all(
      res.blobs
        .filter((blob) => blob.pathname.endsWith(".json"))
        .map(async (blob) => {
          try {
            const obj = await get(blob.pathname, {
              access: "private",
              useCache: false,
            });
            if (!obj?.stream) {
              return null;
            }
            return JSON.parse(
              await new Response(obj.stream).text()
            ) as RunStationEntry;
          } catch {
            return null;
          }
        })
    );
    return sortStationRuns(
      loaded.filter((item): item is RunStationEntry => item !== null)
    );
  } catch {
    return [];
  }
}

/** Write or overwrite a complete run record (best-effort safe for callers). */
export async function writeRun(record: RunRecord): Promise<void> {
  memoryRuns.set(record.id, record);
  if (!useBlobStorage()) {
    return;
  }
  await put(runKey(record.id), JSON.stringify(record), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
  });
}

function applyStationCompletionHeuristics(
  record: RunRecord,
  stations: readonly RunStationEntry[]
): readonly RunStationEntry[] {
  const completedNames = new Set<string>();
  if (record.classifier) {
    completedNames.add("classifier");
  }
  if (record.research) {
    completedNames.add("researcher");
  }
  if (record.analysis) {
    completedNames.add("analyst");
  }
  if (record.implementation && record.stage !== "implementer") {
    completedNames.add("implementer");
  }
  if (record.review || record.status !== "running") {
    completedNames.add("reviewer");
  }
  return stations.map((entry) =>
    completedNames.has(entry.station) && entry.status !== "completed"
      ? {
          ...entry,
          completedAt: entry.completedAt ?? record.updatedAt,
          status: "completed",
        }
      : entry
  );
}

/** Read one run record by id, merging isolated subagent station runs. */
export async function readRun(id: string): Promise<RunRecord | null> {
  if (!isSafeRunId(id)) {
    return null;
  }
  const cached = memoryRuns.get(id);
  if (!useBlobStorage()) {
    if (!cached) {
      return null;
    }
    const stations = await listStationRuns(id);
    const mergedStations = applyStationCompletionHeuristics(
      cached,
      mergeStationRunLists(cached.stationRuns ?? [], stations)
    );
    return { ...cached, stationRuns: mergedStations };
  }

  try {
    const [result, stations] = await Promise.all([
      get(runKey(id), { access: "private", useCache: false }),
      listStationRuns(id),
    ]);
    if (!result?.stream) {
      return cached ?? null;
    }
    const parsed = JSON.parse(
      await new Response(result.stream).text()
    ) as RunRecord;
    const mergedStations = applyStationCompletionHeuristics(
      parsed,
      mergeStationRunLists(parsed.stationRuns ?? [], stations)
    );
    const full = { ...parsed, stationRuns: mergedStations };
    memoryRuns.set(id, full);
    return full;
  } catch {
    return cached ?? null;
  }
}

/** Patch an existing run record in place (origin read via `useCache: false`). */
export async function patchRun(
  id: string,
  patch: RunRecordPatch
): Promise<RunRecord | null> {
  const existing = await readRun(id);
  if (!existing) {
    return null;
  }
  const updated = applyRunPatch(existing, patch);
  await writeRun(updated);
  return updated;
}

/** List run records sorted newest first. */
export async function listRuns(limit = 100): Promise<{
  readonly runs: readonly RunRecord[];
  readonly truncated: boolean;
}> {
  if (!useBlobStorage()) {
    const sorted = [...memoryRuns.values()].sort((a, b) =>
      b.startedAt.localeCompare(a.startedAt)
    );
    return { runs: sorted.slice(0, limit), truncated: sorted.length > limit };
  }

  const keys: string[] = [];
  let cursor: string | undefined;
  let truncated = false;

  for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: paginated Blob listing requires sequential cursor
    const res = await list({ cursor, limit: 100, prefix: RUNS_PREFIX });
    for (const blob of res.blobs) {
      if (blob.pathname.endsWith(".json")) {
        keys.push(blob.pathname);
      }
    }
    if (!(res.hasMore && res.cursor)) {
      break;
    }
    ({ cursor } = res);
    if (page === MAX_LIST_PAGES - 1) {
      truncated = true;
    }
  }

  const recentKeys = keys.slice(-limit);
  const loaded = await Promise.all(
    recentKeys.map(async (pathname) => {
      try {
        const res = await get(pathname, { access: "private", useCache: false });
        if (!res?.stream) {
          return null;
        }
        return JSON.parse(await new Response(res.stream).text()) as RunRecord;
      } catch {
        return null;
      }
    })
  );

  const runs = loaded
    .filter((item): item is RunRecord => item !== null)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));

  return { runs, truncated: truncated || keys.length > limit };
}

/** Clear in-memory run records (test helper). */
export function resetRunMemory(): void {
  memoryRuns.clear();
  memorySessions.clear();
  memoryStations.clear();
}

/** Delete a run record and any isolated subagent station blobs for that run. */
export async function deleteRun(id: string): Promise<boolean> {
  if (!isSafeRunId(id)) {
    return false;
  }
  if (!useBlobStorage()) {
    const existed = memoryRuns.delete(id);
    memoryStations.delete(id);
    return existed;
  }

  const urlsToDelete: string[] = [runKey(id)];
  try {
    let cursor: string | undefined;
    for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: paginated Vercel Blob listing
      const res = await list({
        cursor,
        limit: 100,
        prefix: `${STATIONS_PREFIX}${id}/`,
      });
      for (const blob of res.blobs) {
        urlsToDelete.push(blob.pathname);
      }
      if (!(res.hasMore && res.cursor)) {
        break;
      }
      ({ cursor } = res);
    }
  } catch {
    // Best-effort cleanup of station blobs; still delete the primary run blob.
  }

  await del(urlsToDelete);
  return true;
}
