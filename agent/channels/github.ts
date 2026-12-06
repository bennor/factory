import { githubChannel } from "eve/channels/github";
import { resolveBotName } from "../lib/github/bot-name.js";
import { githubCredentials } from "../lib/github/credentials.js";
import { onCheckSuite, onComment, onIssue } from "../lib/github/hooks.js";
import { mintChannelToken } from "../lib/github/lease.js";

/**
 * GitHub channel: signed webhook intake for allowlisted repositories.
 *
 * The root dispatcher has no sandbox and performs no repository checkout;
 * `turn.started` posts only a lightweight `eyes` acknowledgement reaction.
 */
export default githubChannel({
  botName: resolveBotName,
  credentials: {
    ...githubCredentials,
    installationToken: () => mintChannelToken(),
  },
  events: {
    async "turn.started"(_event, ctx) {
      try {
        await ctx.channel.thread.react("eyes");
      } catch (error) {
        console.warn("[factory] GitHub reaction failed:", error);
      }
    },
  },
  onCheckSuite,
  onComment,
  onIssue,
});
