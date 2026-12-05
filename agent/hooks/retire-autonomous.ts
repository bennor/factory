import { defineHook } from "eve/hooks";
import { isAutonomous } from "../lib/trust.js";

/**
 * Retires unattended factory sessions as soon as their turn settles so
 * sandboxes and session state tear down cleanly after completion.
 */
export default defineHook({
  events: {
    "turn.settled"(_event, ctx) {
      if (isAutonomous(ctx.session.auth.current)) {
        ctx.end("autonomous-turn-complete");
      }
    },
  },
});
