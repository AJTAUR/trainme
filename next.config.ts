import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PGlite (~16 MB) is a dev/e2e-only driver behind a dynamic import (TRAINME_DB_DRIVER=pglite,
  // refused on Vercel); keep it out of every server function bundle.
  // Turbopack emits its wasm/data as build assets, so those are excluded too.
  outputFileTracingExcludes: {
    "*": ["./node_modules/@electric-sql/pglite/**", "./.next/server/assets/pglite.*", "./.next/server/chunks/*pglite*"],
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
