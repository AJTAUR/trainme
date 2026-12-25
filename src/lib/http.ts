import { isOutdatedSchema } from "@/lib/setup/errors";

/** A request that cannot be served, with a message that is safe to show. */
export class RequestError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/** Postgres text cannot hold U+0000, so text with it is refused before it reaches a query. */
export const hasNul = (text: string): boolean => text.includes("\u0000");

/** Parses a JSON body of at most maxBytes. The body is counted while it is read, so content-length is not trusted. */
export async function readJson(req: Request, maxBytes: number): Promise<unknown> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = req.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new RequestError(`The request is too large (at most ${Math.floor(maxBytes / 1024)} KB)`, 413);
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new RequestError("Invalid JSON");
  }
}

/** `error` of the 409 every route sends while the database lacks the latest migration (see /api/account/migrate). */
export const UPDATE_REQUIRED = "update_required";

/** Wraps a route handler: RequestError -> its status; outdated database -> 409 update_required. */
export function route<A extends unknown[]>(handler: (...args: A) => Promise<Response>): (...args: A) => Promise<Response> {
  return async (...args) => {
    try {
      return await handler(...args);
    } catch (e) {
      if (e instanceof RequestError) return Response.json({ error: e.message }, { status: e.status });
      if (isOutdatedSchema(e)) return Response.json({ error: UPDATE_REQUIRED }, { status: 409 });
      throw e;
    }
  };
}
