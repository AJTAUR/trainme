import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // Migrations read ./drizzle at runtime (src/lib/setup/deps.ts); bundle it with both routes that run them.
  outputFileTracingIncludes: {
    "/api/setup/**/*": ["./drizzle/**/*", "./exercise-db.lock.json"],
    "/api/account/migrate": ["./drizzle/**/*"],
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
