import {
  getIdentity,
  type PassportIdentity,
  type RequestLike,
} from "@vercel/passport";

/**
 * Enforces Vercel Passport authentication before any dashboard view or API
 * route renders or reads run data.
 *
 * On Vercel deployments (`VERCEL_ENV` is `production` or `preview`), a
 * cryptographically verified Passport identity is mandatory and local dev
 * identity synthesis is disabled. Locally, `@vercel/passport` supplies a
 * development identity unless `PASSPORT_REQUIRE_VERIFIED=1` is set.
 */

export function isDeployedEnvironment(): boolean {
  return (
    process.env.VERCEL_ENV === "production" ||
    process.env.VERCEL_ENV === "preview"
  );
}

export async function getDashboardIdentity(
  request?: RequestLike
): Promise<PassportIdentity | null> {
  const strict =
    isDeployedEnvironment() || process.env.PASSPORT_REQUIRE_VERIFIED === "1";

  try {
    const identity = request
      ? await getIdentity(request, { development: !strict })
      : await getIdentity(undefined, { development: !strict });
    if (!identity) {
      return null;
    }
    if (strict && !identity.verified) {
      return null;
    }
    return identity;
  } catch {
    return null;
  }
}

export interface DashboardUser {
  readonly email: string | null;
  readonly name: string;
}

export function dashboardUserInfo(identity: PassportIdentity): DashboardUser {
  const name = identity.name?.trim() || identity.email || identity.subject;
  return {
    email: identity.email ?? null,
    name,
  };
}

export function dashboardUserLabel(identity: PassportIdentity): string {
  return dashboardUserInfo(identity).name;
}
