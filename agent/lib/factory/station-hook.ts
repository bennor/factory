import { defineHook } from "eve/hooks";
import { dashboardRunUrl } from "./run-status.js";
import { patchRun, readRunIdForSession } from "./run-store.js";

/**
 * Creates a lightweight subagent lifecycle hook that records each station's
 * own Eve session ID and Vercel Agent Runs link on the parent workflow's run
 * record. Because a child station's turn ends as soon as that station finishes
 * (30s to 2m), operators can inspect completed station Agent Runs live while
 * the overall factory workflow is still executing.
 */
export function createStationRunHook(station: string) {
  return defineHook({
    events: {
      async "session.started"(_event, ctx) {
        const rootSessionId = ctx.session.parent?.rootSessionId;
        if (!rootSessionId) {
          return;
        }
        try {
          const runId = await readRunIdForSession(rootSessionId);
          if (!runId) {
            return;
          }
          const runUrl = await dashboardRunUrl(ctx.session.id);
          await patchRun(runId, {
            upsertStationRun: {
              completedAt: null,
              runUrl,
              sessionId: ctx.session.id,
              startedAt: ctx.now.toISOString(),
              station,
              status: "running",
            },
          });
        } catch (error) {
          console.warn(
            `[factory] Failed to record station start (${station}):`,
            error
          );
        }
      },
      async "turn.settled"(_event, ctx) {
        const rootSessionId = ctx.session.parent?.rootSessionId;
        if (!rootSessionId) {
          return;
        }
        try {
          const runId = await readRunIdForSession(rootSessionId);
          if (!runId) {
            return;
          }
          const runUrl = await dashboardRunUrl(ctx.session.id);
          await patchRun(runId, {
            upsertStationRun: {
              completedAt: ctx.now.toISOString(),
              runUrl,
              sessionId: ctx.session.id,
              startedAt: ctx.now.toISOString(),
              station,
              status: "completed",
            },
          });
        } catch (error) {
          console.warn(
            `[factory] Failed to record station completion (${station}):`,
            error
          );
        }
      },
    },
  });
}
