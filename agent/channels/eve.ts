import { localDev, vercelOidc } from "eve/channels/auth";
import { type EveAuthFn, eveChannel } from "eve/channels/eve";

const localDevAuth = localDev();

const isLocalDevRuntime = (): boolean =>
  process.env.NODE_ENV !== "production" && !process.env.VERCEL;

/**
 * Dev-only: present a trusted local session as an authenticated user.
 * Guarded explicitly against production and Vercel deployment runtimes.
 */
const localDevUser: EveAuthFn = async (request) => {
  if (!isLocalDevRuntime()) {
    return null;
  }
  const local = await localDevAuth(request);
  return local
    ? {
        ...local,
        allowAgentInfo: true,
        allowToolStubs: true,
        principalType: "user",
      }
    : null;
};

export default eveChannel({ auth: [localDevUser, vercelOidc()] });
