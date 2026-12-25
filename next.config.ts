import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // The one-time /setup migrations read ./drizzle at runtime (src/lib/setup/deps.ts); bundle it.
  outputFileTracingIncludes: {
    "/api/setup/**/*": ["./drizzle/**/*", "./exercise-db.lock.json"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
