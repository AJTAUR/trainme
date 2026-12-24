import { defineConfig } from "drizzle-kit";
import { cleanPostgresUrl, getDatabaseUrl } from "./src/db/driver";

const url = getDatabaseUrl();

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: url ? cleanPostgresUrl(url) : "" },
});
