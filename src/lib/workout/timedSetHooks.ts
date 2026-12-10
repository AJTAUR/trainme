/**
 * Lock-screen alert hook points for timed sets. Called by the timer when a
 * countdown starts (or restarts with a new end time) and when it is stopped
 * before reaching zero. Best effort and fire-and-forget: errors are swallowed,
 * nothing is retried or queued, and the timer UI is never blocked. The in-app
 * beep already covers the open-app case.
 */
/**
 * Per-request sequence number. The server applies a schedule/cancel only if its
 * seq beats the stored one, so requests reordered on the network cannot undo
 * newer ones. Same device => monotonic: max(clock, last + 1) stays strictly
 * increasing even when Date.now() repeats or goes backwards.
 */
let lastSeq = 0;
function nextSeq(): number {
  lastSeq = Math.max(Date.now(), lastSeq + 1);
  return lastSeq;
}

function post(url: string, body: Record<string, unknown>): void {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  try {
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...body, seq: nextSeq() }),
      keepalive: true,
    }).catch(() => {});
  } catch { /* best effort */ }
}

export function onTimedSetStarted(setId: string, endsAt: number, label?: string): void {
  post("/api/push/schedule", label ? { setId, endsAt, label: label.slice(0, 80) } : { setId, endsAt });
}

export function onTimedSetCancelled(setId: string): void {
  post("/api/push/cancel", { setId });
}
