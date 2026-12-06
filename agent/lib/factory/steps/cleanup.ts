import { clearRunPin } from "../branch.js";
import { releaseRunLock } from "../lock.js";
import type { BoundTarget } from "../types.js";

/** Release the per-target Blob run lock and clear the session's branch pin. */
export async function cleanupRun(target: BoundTarget): Promise<void> {
  "use step";

  await Promise.all([
    releaseRunLock(target.repo, target.mode, target.targetId),
    clearRunPin(target.rootSessionId),
  ]);
}
