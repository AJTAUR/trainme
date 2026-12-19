import { createSetupHandlers } from "@/lib/setup/handlers";
import { realSetupDeps } from "@/lib/setup/deps";

// One-time setup (docs/deploy.md). Guarded by the SETUP_TOKEN header, not the session.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export function POST(req: Request) {
  return createSetupHandlers(realSetupDeps()).exercises(req);
}
