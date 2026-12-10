import { handleTest } from "@/lib/push";
import { getPushDeps } from "@/lib/pushDeps";

export const runtime = "nodejs";

export const POST = () => handleTest(getPushDeps());
