import type { SandboxSelectorContext } from "eve/sandbox";
import type { VercelSandboxSession } from "eve/sandbox/vercel";
import {
  VercelSandbox,
  type VercelSandboxEnvironmentOptions,
} from "eve/sandbox/vercel";
import { pinnedRepoSpec, readRunPin } from "../factory/branch.js";
import {
  assertAllowedRepo,
  DEFAULT_FACTORY_REPO,
  type RepoSpec,
  repoRemoteUrl,
} from "../repos.js";
import { stampedRepo } from "../trust.js";
import {
  appAccessMessage,
  describeCloneFailure,
  safeErrorMessage,
  sanitizeCommandOutput,
} from "./bootstrap-diagnostics.js";
import { FALLBACK_BOT_NAME, resolveBotName } from "./bot-name.js";
import {
  basePolicy,
  EGRESS_SETUP_HINT,
  egressMode,
  postInitPolicy,
} from "./egress.js";
import { GIT_BINARY } from "./git-cli.js";
import {
  INSTALL_SCRIPTS_OFF_COMMAND,
  installScriptsBlocked,
} from "./install-scripts.js";
import {
  type LeaseDependencies,
  minterForRepo,
  runLeasedGitCommand,
} from "./lease.js";
import { FACTORY_TOOLING_VERSION, installFactoryTooling } from "./tooling.js";

const SNAPSHOT_OPTIONS = {
  keepLastSnapshots: { count: 1, deleteEvicted: true },
  resources: { vcpus: 4 },
  snapshotExpiration: 14 * 24 * 60 * 60 * 1000,
} satisfies VercelSandboxEnvironmentOptions;

export const FACTORY_SANDBOX_CREATE_OPTIONS = {
  ...SNAPSHOT_OPTIONS,
  env: { FACTORY_TOOLING_VERSION },
  prepare: installFactoryTooling,
} satisfies VercelSandboxEnvironmentOptions;

export function createFactoryEnvironment(
  extraPrepare?: VercelSandboxEnvironmentOptions["prepare"],
  extraEnv: Readonly<Record<string, string>> = {}
) {
  return VercelSandbox.environment({
    ...SNAPSHOT_OPTIONS,
    env: { FACTORY_TOOLING_VERSION, ...extraEnv },
    prepare: extraPrepare
      ? async (sandbox) => {
          await installFactoryTooling(sandbox);
          await extraPrepare(sandbox);
        }
      : installFactoryTooling,
  });
}

export const factoryOpenOptions = () => ({ networkPolicy: basePolicy() });

export const cloneCommand = (url: string): string =>
  `${GIT_BINARY} clone --depth 50 ${url} repo && ${GIT_BINARY} -C repo config remote.origin.fetch '+refs/heads/*:refs/remotes/origin/*'`;

async function runOrThrow(
  sandbox: VercelSandboxSession,
  command: string
): Promise<void> {
  const result = await sandbox.run({ command });
  if (result.exitCode !== 0) {
    throw new Error(
      sanitizeCommandOutput(
        `Sandbox command failed (exit ${result.exitCode}): ${command}\n${String(
          result.stderr || result.stdout
        ).trim()}`
      )
    );
  }
}

const SAFE_BOT_NAME = /^[A-Za-z0-9._-]+$/;

async function gitIdentity(): Promise<{ email: string; name: string }> {
  const resolved = await resolveBotName().catch(() => FALLBACK_BOT_NAME);
  const safe = SAFE_BOT_NAME.test(resolved) ? resolved : FALLBACK_BOT_NAME;
  return {
    email: `${safe.toLowerCase()}[bot]@users.noreply.github.com`,
    name: `${safe}[bot]`,
  };
}

/**
 * Resolve which allowlisted repository a station sandbox should clone for the
 * active session: stamped webhook repo -> active run pin -> default repo.
 */
export async function resolveStationRepo(
  ctx: SandboxSelectorContext
): Promise<RepoSpec> {
  const stamped = stampedRepo(ctx.session.auth.current);
  if (stamped) {
    return assertAllowedRepo(stamped);
  }
  const rootSessionId = ctx.session.parent?.rootSessionId ?? ctx.session.id;
  const pin = await readRunPin(rootSessionId);
  return pinnedRepoSpec(pin) ?? DEFAULT_FACTORY_REPO;
}

const inFlightInit = new Map<string, Promise<void>>();

/**
 * Two-phase station sandbox initialization (concurrency-safe and idempotent):
 *
 * Phase 1 (init): deduplicate concurrent calls against the same sandbox, skip
 * re-cloning if `/workspace/.factory-initialized` and `/workspace/repo/.git`
 * already exist, otherwise configure git identity, block package install
 * scripts, clear any partial `/workspace/repo`, clone the allowlisted target
 * repository under a single-command `repo-read` lease, restore registry
 * allowlist for `FACTORY_SETUP_COMMAND`, copy trusted base-branch
 * `AGENTS.md`/`CLAUDE.md` to `/workspace/`, and write the sentinel marker.
 *
 * Phase 2 (execution): immediately drop the sandbox network policy to
 * `deny-all` (`postInitPolicy()`) before returning control to the station LLM.
 */
export function factoryInit(
  sandbox: VercelSandboxSession,
  lease: LeaseDependencies = {},
  repo: RepoSpec = DEFAULT_FACTORY_REPO
): Promise<void> {
  const key = sandbox.name || "__default__";
  const existing = inFlightInit.get(key);
  if (existing) {
    return existing;
  }
  const task = runFactoryInit(sandbox, lease, repo).finally(() => {
    inFlightInit.delete(key);
  });
  inFlightInit.set(key, task);
  return task;
}

async function runFactoryInit(
  sandbox: VercelSandboxSession,
  lease: LeaseDependencies,
  repo: RepoSpec
): Promise<void> {
  const check = await sandbox.run({
    command:
      "if [ -f /workspace/.factory-initialized ] && [ -d /workspace/repo/.git ]; then echo FACTORY_READY; fi",
  });
  if (check.exitCode === 0 && check.stdout.includes("FACTORY_READY")) {
    await sandbox.setNetworkPolicy(postInitPolicy());
    return;
  }

  const identity = await gitIdentity();
  await runOrThrow(
    sandbox,
    [
      `git config --global --add safe.directory /workspace && git config --global --add safe.directory /workspace/repo && git config --global user.name "${identity.name}" && git config --global user.email "${identity.email}"`,
      ...(installScriptsBlocked() ? [INSTALL_SCRIPTS_OFF_COMMAND] : []),
      "rm -rf /workspace/repo",
    ].join(" && ")
  );

  const scopedLease: LeaseDependencies = {
    ...lease,
    mint: lease.mint ?? minterForRepo(repo),
    repo,
  };

  let clone: Awaited<ReturnType<typeof runLeasedGitCommand>>;
  try {
    clone = await runLeasedGitCommand(
      sandbox,
      cloneCommand(repoRemoteUrl(repo)),
      scopedLease
    );
  } catch (error) {
    throw new Error(
      error instanceof Error && error.message.startsWith("Could not mint")
        ? appAccessMessage(repo.fullName)
        : describeCloneFailure(repo.fullName, safeErrorMessage(error)),
      { cause: error }
    );
  }
  if (clone.exitCode !== 0) {
    throw new Error(
      describeCloneFailure(
        repo.fullName,
        sanitizeCommandOutput(`${clone.stderr}\n${clone.stdout}`)
      )
    );
  }

  // Copy trusted default-branch project instructions to /workspace/ so
  // eve/extensions/code picks them up without trusting feature-branch edits.
  await sandbox.run({
    command:
      "if [ -f /workspace/repo/AGENTS.md ]; then cp /workspace/repo/AGENTS.md /workspace/AGENTS.md; elif [ -f /workspace/repo/CLAUDE.md ]; then cp /workspace/repo/CLAUDE.md /workspace/CLAUDE.md; fi",
  });

  const setup = process.env.FACTORY_SETUP_COMMAND;
  if (setup) {
    await sandbox.setNetworkPolicy(basePolicy());
    try {
      await runOrThrow(sandbox, `cd repo && ${setup}`);
    } catch (error) {
      if (egressMode() === "open" || !(error instanceof Error)) {
        throw error;
      }
      throw new Error(`${error.message}\n${EGRESS_SETUP_HINT}`, {
        cause: error,
      });
    }
  }

  await sandbox.run({
    command: "touch /workspace/.factory-initialized",
  });

  // Phase 2: lock sandbox offline before handing control to the station LLM.
  await sandbox.setNetworkPolicy(postInitPolicy());
}
