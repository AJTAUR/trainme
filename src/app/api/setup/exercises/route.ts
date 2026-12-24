import { createSetupHandlers } from "@/lib/setup/handlers";
import { realSetupDeps } from "@/lib/setup/deps";

// One-time setup (docs/deploy.md). Guarded by the x-setup-token header (src/lib/setup/token.ts), not the session.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export function POST(req: Request) {
  return createSetupHandlers(realSetupDeps()).exercises(req);
}
