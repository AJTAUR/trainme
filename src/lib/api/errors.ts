/**
 * One place that turns a failed API call into a sentence a person can act on. A database that has
 * not been updated yet answers 409 {error:"update_required"}; the screens never show that code or
 * "Request failed (409)": they say what to do, and raise a shared flag so every screen (the tab
 * screens' banner, the frame routes' banner) can offer the update.
 */
export const UPDATE_MESSAGE = "TrainMe needs a quick update. Open Settings, then App updates.";
export const UPDATE_CODE = "update_required";

/** A failed call: `code` is the server's `error` text, `message` is safe to show. */
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string | undefined, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

let flag = false;
const listeners = new Set<() => void>();

export const isUpdateRequired = () => flag;
export const updateRequiredSnapshot = () => flag;
export function subscribeUpdateRequired(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
/** Some call answered "update_required". */
export function noteUpdateRequired(): void {
  if (flag) return;
  flag = true;
  for (const fn of [...listeners]) fn();
}
/** After the update was applied (and for tests). */
export function resetUpdateRequired(): void {
  if (!flag) return;
  flag = false;
  for (const fn of [...listeners]) fn();
}

/** The sentence for a response with this status and (already parsed) body. */
export function apiMessage(status: number, body: unknown, fallback: string): string {
  const error = body && typeof body === "object" ? (body as { error?: unknown }).error : undefined;
  if (status === 409 && error === UPDATE_CODE) return UPDATE_MESSAGE;
  return typeof error === "string" && error.trim() && error !== UPDATE_CODE ? error : fallback;
}

/** Reads a failed response into a sentence (and raises the update flag when that is the cause). */
export async function readApiError(res: Response, fallback: string): Promise<string> {
  const body: unknown = await res.json().catch(() => null);
  const isUpdate = res.status === 409 && !!body && typeof body === "object" && (body as { error?: unknown }).error === UPDATE_CODE;
  if (isUpdate) noteUpdateRequired();
  return apiMessage(res.status, body, fallback);
}

/** Throws an ApiError for a failed response. */
export async function failWith(res: Response, fallback: string): Promise<never> {
  const message = await readApiError(res, fallback);
  throw new ApiError(res.status, message === UPDATE_MESSAGE ? UPDATE_CODE : undefined, message);
}

const RAW_STATUS = /^Request failed \(\d+\)$/;

/** The sentence for anything thrown while calling the API. */
export function errorOf(e: unknown, fallback: string): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error && e.message && !RAW_STATUS.test(e.message) && e.message !== UPDATE_CODE && !/^\d{3}$/.test(e.message)) return e.message;
  return fallback;
}
