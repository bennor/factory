import { withEve } from "eve/vercel";

/**
 * Composes the read-only Next.js dashboard (`apps/web`) alongside the Eve
 * software factory agent (`agent/`). `withEve` routes `/eve/v1/*` (including
 * GitHub webhooks at `/eve/v1/github`) to the agent before anything reaches
 * the web service.
 */
export const config = withEve({
  services: {
    web: {
      buildCommand: "pnpm exec next build --webpack",
      entrypoint: "apps/web",
      framework: "nextjs",
      routePrefix: "/",
    },
  },
});
