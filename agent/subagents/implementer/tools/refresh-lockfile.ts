import { defineTool } from "eve/tools";
import { z } from "zod";
import {
  egressMode,
  extraDomains,
  postInitPolicy,
  REGISTRY_HOSTS,
} from "../../../lib/github/egress.js";
import type { LeaseSandbox } from "../../../lib/github/lease.js";
import { environment } from "../sandbox.js";

/**
 * Narrowed, single-command registry lease for `implementer` to refresh
 * lockfiles and install updated packages after editing `package.json`.
 *
 * Opens ONLY public package registries (`REGISTRY_HOSTS` + optional deployer
 * domains), forces install scripts OFF (`--ignore-scripts`), exposes zero
 * GitHub tokens, accepts no arbitrary shell arguments, and unconditionally
 * restores `postInitPolicy()` (`deny-all`) in `finally`.
 */

const INSTALL_COMMANDS: Readonly<
  Record<"pnpm" | "npm" | "yarn" | "bun", string>
> = {
  bun: "cd /workspace/repo && bun install --ignore-scripts",
  npm: "cd /workspace/repo && npm install --ignore-scripts",
  pnpm: "cd /workspace/repo && pnpm install --ignore-scripts --no-frozen-lockfile",
  yarn: "cd /workspace/repo && yarn install --ignore-scripts",
};

const INSTALL_TIMEOUT_MS = 180_000;

function registryOnlyPolicy() {
  if (egressMode() === "open") {
    return "allow-all" as const;
  }
  const hosts = [...new Set([...REGISTRY_HOSTS, ...extraDomains()])];
  return {
    allow: Object.fromEntries(hosts.map((host) => [host, []])),
  };
}

export default defineTool({
  description:
    "Refresh dependencies and lockfile in /workspace/repo after editing package.json. Temporarily opens public package registries only (install scripts disabled, zero GitHub credentials), then restores deny-all egress.",
  async execute(input, ctx) {
    const sandbox: LeaseSandbox = await ctx.getSandbox(environment);
    const command = INSTALL_COMMANDS[input.manager];
    await sandbox.setNetworkPolicy(registryOnlyPolicy());
    try {
      const signal = ctx.abortSignal
        ? AbortSignal.any([
            ctx.abortSignal,
            AbortSignal.timeout(INSTALL_TIMEOUT_MS),
          ])
        : AbortSignal.timeout(INSTALL_TIMEOUT_MS);
      const result = await sandbox.run({
        command,
        env: {
          CI: "true",
          npm_config_ignore_scripts: "true",
          YARN_ENABLE_SCRIPTS: "false",
        },
        signal,
      });
      return {
        command,
        exitCode: result.exitCode,
        stderr: result.stderr.slice(-4000),
        stdout: result.stdout.slice(-4000),
      };
    } finally {
      await sandbox.setNetworkPolicy(postInitPolicy());
    }
  },
  inputSchema: z.object({
    manager: z
      .enum(["pnpm", "npm", "yarn", "bun"])
      .describe("Repository package manager."),
  }),
});
