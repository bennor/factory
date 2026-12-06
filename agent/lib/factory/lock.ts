import { del, get, put } from "@vercel/blob";
import { type RepoSpec, repoSlug } from "../repos.js";
import type { FactoryMode } from "./types.js";

/**
 * Durable private Vercel Blob locks and CI-fix attempt counters.
 *
 * Replaces fragile PR-comment counting with atomic Blob state (falling back to
 * in-memory state when Blob storage is unavailable in offline unit tests).
 */

export const MAX_CI_FIX_ATTEMPTS = 2;
export const LOCK_TTL_MS = 30 * 60 * 1000;

interface LockRecord {
  readonly acquiredAt: string;
  readonly expiresAt: number;
  readonly ownerSessionId: string;
}

interface AttemptRecord {
  readonly attempts: number;
  readonly updatedAt: string;
}

const memoryLocks = new Map<string, LockRecord>();
const memoryAttempts = new Map<string, AttemptRecord>();

const useBlobStorage = (): boolean =>
  Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.VERCEL);

export const lockKey = (
  repo: RepoSpec,
  mode: FactoryMode,
  targetId: number
): string => `locks/${repoSlug(repo)}/${mode}-${targetId}.json`;

export const ciAttemptsKey = (repo: RepoSpec, pullNumber: number): string =>
  `ci-attempts/${repoSlug(repo)}/pr-${pullNumber}.json`;

/** Acquire an exclusive per-target run lock, respecting stale-lock TTLs. */
export async function acquireRunLock(
  repo: RepoSpec,
  mode: FactoryMode,
  targetId: number,
  ownerSessionId: string,
  now: number = Date.now()
): Promise<boolean> {
  const key = lockKey(repo, mode, targetId);
  const record: LockRecord = {
    acquiredAt: new Date(now).toISOString(),
    expiresAt: now + LOCK_TTL_MS,
    ownerSessionId,
  };

  if (!useBlobStorage()) {
    const existing = memoryLocks.get(key);
    if (
      existing &&
      existing.expiresAt > now &&
      existing.ownerSessionId !== ownerSessionId
    ) {
      return false;
    }
    memoryLocks.set(key, record);
    return true;
  }

  try {
    await put(key, JSON.stringify(record), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: "application/json",
    });
    return true;
  } catch {
    const existing = await readBlobJson<LockRecord>(key);
    if (
      existing &&
      existing.expiresAt > now &&
      existing.ownerSessionId !== ownerSessionId
    ) {
      return false;
    }
    await put(key, JSON.stringify(record), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
    });
    return true;
  }
}

/** Release a run lock in a workflow `finally` block. */
export async function releaseRunLock(
  repo: RepoSpec,
  mode: FactoryMode,
  targetId: number
): Promise<void> {
  const key = lockKey(repo, mode, targetId);
  memoryLocks.delete(key);
  if (!useBlobStorage()) {
    return;
  }
  try {
    await del(key);
  } catch {
    // Best-effort release; TTL prevents permanent deadlocks.
  }
}

/**
 * Check and increment the CI-fix attempt counter for a pull request.
 * Returns `{ allowed: false, attempts }` once {@link MAX_CI_FIX_ATTEMPTS} is reached.
 */
export async function claimCiFixAttempt(
  repo: RepoSpec,
  pullNumber: number,
  now: number = Date.now()
): Promise<{ readonly allowed: boolean; readonly attempts: number }> {
  const key = ciAttemptsKey(repo, pullNumber);

  if (!useBlobStorage()) {
    const current = memoryAttempts.get(key)?.attempts ?? 0;
    if (current >= MAX_CI_FIX_ATTEMPTS) {
      return { allowed: false, attempts: current };
    }
    const next = current + 1;
    memoryAttempts.set(key, {
      attempts: next,
      updatedAt: new Date(now).toISOString(),
    });
    return { allowed: true, attempts: next };
  }

  const existing = await readBlobJson<AttemptRecord>(key);
  const current = existing?.attempts ?? 0;
  if (current >= MAX_CI_FIX_ATTEMPTS) {
    return { allowed: false, attempts: current };
  }
  const next = current + 1;
  await put(
    key,
    JSON.stringify({
      attempts: next,
      updatedAt: new Date(now).toISOString(),
    } satisfies AttemptRecord),
    {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
    }
  );
  return { allowed: true, attempts: next };
}

/** Clear in-memory locks and counters (test helper). */
export function resetMemoryState(): void {
  memoryLocks.clear();
  memoryAttempts.clear();
}

async function readBlobJson<T>(key: string): Promise<T | null> {
  try {
    const result = await get(key, { access: "private" });
    if (!result?.stream) {
      return null;
    }
    return JSON.parse(await new Response(result.stream).text()) as T;
  } catch {
    return null;
  }
}
