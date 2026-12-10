import { handleSchedule } from "@/lib/push";
import { getPushDeps } from "@/lib/pushDeps";

export const runtime = "nodejs";

export const POST = (req: Request) => handleSchedule(getPushDeps(), req);
