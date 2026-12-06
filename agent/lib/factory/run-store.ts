import { get, list, put } from "@vercel/blob";
import {
  applyRunPatch,
  isSafeRunId,
  type RunRecord,
  type RunRecordPatch,
} from "./run-record.js";

/**
 * Durable private Vercel Blob storage for factory run records under
 * `factory-runs/<runId>.json`, with an in-memory fallback for offline tests
 * and local development without a Blob store.
 */

export const RUNS_PREFIX = "factory-runs/";
const MAX_LIST_PAGES = 20;

const memoryRuns = new Map<string, RunRecord>();

const useBlobStorage = (): boolean =>
  Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.VERCEL);

const runKey = (id: string): string => {
  if (!isSafeRunId(id)) {
    throw new Error(`Invalid run id '${id}'.`);
  }
  return `${RUNS_PREFIX}${id}.json`;
};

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

/** Read one run record by id, or null if not found. */
export async function readRun(id: string): Promise<RunRecord | null> {
  if (!isSafeRunId(id)) {
    return null;
  }
  const cached = memoryRuns.get(id);
  if (cached && !useBlobStorage()) {
    return cached;
  }
  if (!useBlobStorage()) {
    return null;
  }
  try {
    const result = await get(runKey(id), { access: "private" });
    if (!result?.stream) {
      return cached ?? null;
    }
    const parsed = JSON.parse(
      await new Response(result.stream).text()
    ) as RunRecord;
    memoryRuns.set(id, parsed);
    return parsed;
  } catch {
    return cached ?? null;
  }
}

/** Patch an existing run record in place. */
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
        const res = await get(pathname, { access: "private" });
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
}
