import { withEve } from "eve/vercel";

/**
 * Composes the read-only Next.js dashboard (`apps/web`) alongside the Eve
 * software factory agent (`agent/`). `withEve` routes `/eve/v1/*` (including
 * GitHub webhooks at `/eve/v1/github`) to the agent before anything reaches
 * the web service.
 */
export default await withEve({
  routes: [
    {
      destination: { service: "web", type: "service" },
      src: "^(.*)$",
    },
  ],
  services: {
    web: {
      buildCommand:
        "node ../../node_modules/next/dist/bin/next build --webpack",
      devCommand: "node ../../node_modules/next/dist/bin/next dev --webpack",
      framework: "nextjs",
      root: "apps/web",
    },
  },
});
