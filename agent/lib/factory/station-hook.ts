import { defineHook } from "eve/hooks";
import { type FactoryAgent, MODELS } from "../models.js";
import { dashboardRunUrl } from "./run-status.js";
import { readRunIdForSession, writeStationRun } from "./run-store.js";

/**
 * Creates a lightweight subagent lifecycle hook that records each subagent's
 * own Eve session ID, assigned model, and Vercel Agent Runs link in an
 * isolated per-station Blob (`factory-stations/<runId>/<sessionId>.json`).
 *
 * Isolating station hook writes from `factory-runs/<runId>.json` eliminates
 * concurrent read-modify-write races with workflow stage updates.
 */
export function createStationRunHook(
  station: Exclude<FactoryAgent, "orchestrator">
) {
  const model = MODELS[station];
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
          await writeStationRun(runId, {
            completedAt: null,
            model,
            runUrl,
            sessionId: ctx.session.id,
            startedAt: ctx.now.toISOString(),
            station,
            status: "running",
          });
        } catch (error) {
          console.warn(
            `[factory] Failed to record subagent start (${station}):`,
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
          await writeStationRun(runId, {
            completedAt: ctx.now.toISOString(),
            model,
            runUrl,
            sessionId: ctx.session.id,
            startedAt: ctx.now.toISOString(),
            station,
            status: "completed",
          });
        } catch (error) {
          console.warn(
            `[factory] Failed to record subagent completion (${station}):`,
            error
          );
        }
      },
    },
  });
}
