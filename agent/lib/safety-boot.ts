/**
 * Boot-time production safety guard.
 *
 * Refuses to start in production when dangerous overrides that weaken sandbox
 * egress, install-script blocking, workflow-file protection, or token
 * narrowing are present in the environment.
 */

const FORBIDDEN_PROD_OVERRIDES: readonly {
  readonly envVar: string;
  readonly isUnsafe: (value: string) => boolean;
  readonly message: string;
}[] = [
  {
    envVar: "FACTORY_SANDBOX_EGRESS",
    isUnsafe: (value) => value.trim().toLowerCase() === "open",
    message: "FACTORY_SANDBOX_EGRESS=open is forbidden in production.",
  },
  {
    envVar: "FACTORY_ALLOW_INSTALL_SCRIPTS",
    isUnsafe: (value) => value.trim() === "1",
    message: "FACTORY_ALLOW_INSTALL_SCRIPTS=1 is forbidden in production.",
  },
  {
    envVar: "FACTORY_ALLOW_WORKFLOW_CHANGES",
    isUnsafe: (value) => value.trim() === "1",
    message: "FACTORY_ALLOW_WORKFLOW_CHANGES=1 is forbidden in production.",
  },
  {
    envVar: "FACTORY_TOKEN_FALLBACK",
    isUnsafe: (value) => {
      const normalized = value.trim().toLowerCase();
      return normalized !== "" && normalized !== "none";
    },
    message: "FACTORY_TOKEN_FALLBACK must be unset or 'none' in production.",
  },
];

/**
 * Validate production safety invariants. Throws if `VERCEL_ENV === "production"`
 * and any unsafe override is configured.
 */
export function assertProductionSafety(
  env: Readonly<Record<string, string | undefined>> = process.env
): void {
  if (env.VERCEL_ENV !== "production") {
    return;
  }
  const violations: string[] = [];
  for (const rule of FORBIDDEN_PROD_OVERRIDES) {
    const value = env[rule.envVar];
    if (typeof value === "string" && rule.isUnsafe(value)) {
      violations.push(rule.message);
    }
  }
  if (violations.length > 0) {
    throw new Error(
      `Refusing to boot factory in production with unsafe overrides:\n- ${violations.join("\n- ")}`
    );
  }
}
