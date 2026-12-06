import { del, get, put } from "@vercel/blob";
import { FACTORY_BRANCH_PREFIX } from "../constants.js";
import { assertAllowedRepo, type RepoSpec } from "../repos.js";

/**
 * Deterministic branch naming and per-run branch pin storage.
 *
 * Each active workflow run pins its assigned `(repo, branch)` under
 * `pins/<rootSessionId>.json` in private Vercel Blob (falling back to process
 * memory when Blob storage is unavailable in local dev or tests). Station
 * sandboxes and the implementer's push gate read this pin so an implementer
 * can push only to the single branch assigned to its own run.
 */

export interface RunPin {
  readonly branch: string;
  readonly createdAt: string;
  readonly repo: string;
  readonly rootSessionId: string;
}

const PIN_PREFIX = "pins/";
const SLUG_DISALLOWED = /[^a-z0-9]+/g;
const SLUG_TRIM = /^-+|-+$/g;
const SAFE_BRANCH = /^[A-Za-z0-9._/-]+$/;

const memoryPins = new Map<string, RunPin>();

const pinKey = (rootSessionId: string): string =>
  `${PIN_PREFIX}${rootSessionId.replace(/[^A-Za-z0-9_-]/g, "_")}.json`;

const useBlobStorage = (): boolean =>
  Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.VERCEL);

/** Derive a deterministic, validated feature branch name for a work item. */
export function buildBranchName(
  type: string,
  targetId: number,
  title: string,
  prefix: string = FACTORY_BRANCH_PREFIX
): string {
  const safeType =
    type
      .toLowerCase()
      .replace(SLUG_DISALLOWED, "-")
      .replace(SLUG_TRIM, "")
      .slice(0, 16) || "task";
  const slug =
    title
      .toLowerCase()
      .replace(SLUG_DISALLOWED, "-")
      .slice(0, 32)
      .replace(SLUG_TRIM, "") || "work";
  const branch = `${prefix}${safeType}-${targetId}-${slug}`;
  if (!SAFE_BRANCH.test(branch) || branch.includes("..")) {
    throw new Error(`Generated invalid branch name '${branch}'.`);
  }
  return branch;
}

/** Persist the active run's pinned repository and branch. */
export async function writeRunPin(pin: RunPin): Promise<void> {
  assertAllowedRepo(pin.repo);
  memoryPins.set(pin.rootSessionId, pin);
  if (!useBlobStorage()) {
    return;
  }
  await put(pinKey(pin.rootSessionId), JSON.stringify(pin), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
  });
}

/** Read back the active run's pin, or null when none is set. */
export async function readRunPin(
  rootSessionId: string
): Promise<RunPin | null> {
  const cached = memoryPins.get(rootSessionId);
  if (cached) {
    return cached;
  }
  if (!useBlobStorage()) {
    return null;
  }
  try {
    const result = await get(pinKey(rootSessionId), { access: "private" });
    if (!result?.stream) {
      return null;
    }
    const parsed = JSON.parse(
      await new Response(result.stream).text()
    ) as RunPin;
    assertAllowedRepo(parsed.repo);
    return parsed;
  } catch {
    return null;
  }
}

/** Remove the active run's pin on workflow completion. */
export async function clearRunPin(rootSessionId: string): Promise<void> {
  memoryPins.delete(rootSessionId);
  if (!useBlobStorage()) {
    return;
  }
  try {
    await del(pinKey(rootSessionId));
  } catch {
    // Best-effort cleanup; expired pins are harmless once session ends.
  }
}

/** Validate that a candidate push branch matches the active run pin. */
export function assertMatchesPinnedBranch(
  branch: string,
  pin: RunPin | null
): void {
  if (pin === null) {
    return;
  }
  if (branch !== pin.branch) {
    throw new Error(
      `Push refused: branch '${branch}' does not match active run pin '${pin.branch}'.`
    );
  }
}

/** Resolve the target repository spec from a run pin when present. */
export function pinnedRepoSpec(pin: RunPin | null): RepoSpec | null {
  return pin ? assertAllowedRepo(pin.repo) : null;
}
