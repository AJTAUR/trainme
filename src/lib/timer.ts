export type Timer = { endsAt: number };

export function startTimer(durationSec: number, now: number): Timer {
  return { endsAt: now + durationSec * 1000 };
}

const nz = (n: number) => (Number.isFinite(n) ? n : 0);

export function remainingMs(t: Timer, now: number): number {
  return Math.max(0, nz(t.endsAt - now));
}

/** Adds deltaSec to endsAt; never moves endsAt before `now`. */
export function adjust(t: Timer, deltaSec: number, now: number): Timer {
  return { endsAt: Math.max(now, t.endsAt + deltaSec * 1000) };
}

export function elapsedMs(startedAt: number, pausedMs: number, now: number): number {
  return Math.max(0, nz(now - startedAt - pausedMs));
}

function fmt(totalSec: number): string {
  const s = Math.max(0, nz(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** m:ss under an hour, h:mm:ss otherwise; floors to whole seconds. */
export function formatDuration(ms: number): string {
  return fmt(Math.floor(Math.max(0, nz(ms)) / 1000));
}

/** Like formatDuration but rounds up (countdowns show 0:01 until truly done). */
export function formatRemaining(ms: number): string {
  return fmt(Math.ceil(Math.max(0, nz(ms)) / 1000));
}
