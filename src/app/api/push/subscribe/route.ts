import { getDb } from "@/db/client";
import { handleSubscribe, handleUnsubscribe } from "@/lib/push";

export const runtime = "nodejs";

export const POST = (req: Request) => handleSubscribe(getDb(), req);
export const DELETE = (req: Request) => handleUnsubscribe(getDb(), req);
