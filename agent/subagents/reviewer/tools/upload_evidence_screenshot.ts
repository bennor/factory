import { defineTool } from "eve/tools";
import { z } from "zod";
import { uploadScreenshotEvidence } from "../../../lib/evidence/screenshot.js";
import { environment } from "../sandbox.js";

/**
 * Upload a PNG screenshot captured inside the reviewer's offline sandbox to
 * Vercel Blob from the app runtime so it can be embedded in the draft PR and
 * compliance evidence manifest.
 */
export default defineTool({
  description:
    "Upload a PNG screenshot file saved inside the sandbox (e.g. /tmp/home.png) as visual verification evidence for the pull request. Returns the HTTPS URL to include in your structured output `screenshots` array.",
  async execute({ caption, path, route }, ctx) {
    const sandbox = await ctx.getSandbox(environment);
    const rootSessionId = ctx.session.parent?.rootSessionId ?? ctx.session.id;
    return await uploadScreenshotEvidence({
      caption,
      path,
      rootSessionId,
      route,
      sandbox,
      signal: ctx.abortSignal,
    });
  },
  inputSchema: z.object({
    caption: z
      .string()
      .min(3)
      .max(160)
      .describe(
        "Short plain-English caption describing what the screenshot proves."
      ),
    path: z
      .string()
      .min(5)
      .max(200)
      .describe(
        "Absolute path to the PNG screenshot inside /tmp or /workspace (e.g. /tmp/calculator.png)."
      ),
    route: z
      .string()
      .min(1)
      .max(120)
      .describe(
        "The URL route or path captured (e.g. '/calculators/repayments')."
      ),
  }),
  outputSchema: z.object({
    caption: z.string(),
    route: z.string(),
    url: z.string(),
  }),
});
