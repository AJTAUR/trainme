import { getDb } from "@/db/client";
import { createDatabaseUpdateHandlers } from "@/lib/account/databaseUpdate";
import { migrateActiveDb, migrationsFolder } from "@/lib/setup/deps";

// Behind the session (src/middleware.ts). next.config.ts bundles ./drizzle into this function.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const handlers = createDatabaseUpdateHandlers({ getDb, migrate: migrateActiveDb, migrationsFolder: migrationsFolder() });

export const GET = handlers.status;
export const POST = handlers.run;
