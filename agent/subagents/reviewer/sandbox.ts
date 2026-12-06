import { installAgentBrowser } from "@agent-browser/eve/sandbox";
import { defineSandbox } from "eve/sandbox";
import {
  createFactoryEnvironment,
  factoryInit,
  factoryOpenOptions,
  resolveStationRepo,
} from "../../lib/github/repo-sandbox.js";

/**
 * Reviewer sandbox: independent checkout of the target repository with
 * headless Chromium (`@agent-browser/eve`) baked into the snapshot so UI
 * changes can be booted and photographed on localhost under `deny-all` egress.
 */
export const environment = createFactoryEnvironment(
  async (sandbox) => {
    await installAgentBrowser(sandbox).catch((error: unknown) => {
      console.warn(
        "[factory] agent-browser snapshot install failed; will retry on first use:",
        error
      );
    });
  },
  { AGENT_BROWSER_PREWARM: "1" }
);

export default defineSandbox(async (ctx) => {
  const repo = await resolveStationRepo(ctx);
  const sandbox = await environment.open(factoryOpenOptions());
  await factoryInit(sandbox, {}, repo);
  return sandbox;
});
