import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

const repoRoot = path.join(import.meta.dirname, "../..");

const rootEnvFile = path.join(repoRoot, ".env.local");
if (existsSync(rootEnvFile)) {
  process.loadEnvFile(rootEnvFile);
}

const nextConfig: NextConfig = {
  agentRules: false,
  experimental: {
    extensionAlias: { ".js": [".ts", ".tsx", ".js"] },
    externalDir: true,
  },
  outputFileTracingRoot: repoRoot,
  reactStrictMode: true,
  typescript: { ignoreBuildErrors: true },
};

export default nextConfig;
