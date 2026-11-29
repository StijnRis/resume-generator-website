import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  env: {
    // Evaluated at build time, so it reflects when this version was deployed.
    NEXT_PUBLIC_BUILT_AT: new Date().toISOString(),
    NEXT_PUBLIC_COMMIT_SHA:
      process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.COMMIT_SHA ?? "",
  },
};

export default nextConfig;
