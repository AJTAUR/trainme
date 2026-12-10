import { getDb } from "@/db/client";
import { getOwnerContext } from "./ownerContext";

/** Owner context for a request; the optional `?tz=` is honoured only while no settings row exists. */
export async function ctxFor(req: Request) {
  const tz = new URL(req.url).searchParams.get("tz");
  return getOwnerContext(getDb(), tz);
}
