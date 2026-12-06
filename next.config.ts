import { withEve } from "eve/next";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  experimental: {
    extensionAlias: { ".js": [".ts", ".tsx", ".js"] },
  },
  reactStrictMode: true,
  typescript: {
    ignoreBuildErrors: true,
    tsconfigPath: "tsconfig.web.json",
  },
};

export default withEve(nextConfig);
