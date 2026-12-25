"use client";

import { useCallback, useEffect, useState } from "react";

type Phase = "checking" | "current" | "available" | "updating" | "unknown";
const URL = "/api/account/migrate";
const FAILED = "Could not update. Check your connection and try again.";

/** Database update state from /api/account/migrate. Updating only ever happens on a tap. */
function useDatabaseUpdate() {
  const [phase, setPhase] = useState<Phase>("checking");
  const [error, setError] = useState("");

  const check = useCallback(async () => {
    try {
      const res = await fetch(URL);
      const body = res.ok ? ((await res.json()) as { upToDate?: unknown }) : null;
      setPhase(body?.upToDate === true ? "current" : body?.upToDate === false ? "available" : "unknown");
    } catch {
      setPhase("unknown");
    }
  }, []);

  useEffect(() => {
    // The first check when the component appears is the purpose of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void check();
  }, [check]);

  const recheck = () => { setPhase("checking"); setError(""); void check(); };

  /** Resolves to true once the database is up to date. */
  async function update(): Promise<boolean> {
    setPhase("updating");
    setError("");
    try {
      const res = await fetch(URL, { method: "POST" });
      if (res.ok) { setPhase("current"); return true; }
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      setError(body?.error ?? FAILED);
    } catch {
      setError(FAILED);
    }
    setPhase("available");
    return false;
  }

  return { phase, error, recheck, update };
}

const STATUS_TEXT: Record<Phase, string> = {
  checking: "Checking…", current: "Database up to date", available: "Update available", updating: "Updating…", unknown: "Could not check",
};
const updateButton = "min-h-11 rounded-field bg-primary px-4 text-sm font-semibold text-primary-ink disabled:opacity-60";

/** Settings: "Check for app updates" with the result, and "Update now" when there is one. */
export function DatabaseUpdateRow() {
  const { phase, error, recheck, update } = useDatabaseUpdate();
  const busy = phase === "checking" || phase === "updating";
  return (
    <>
      <button
        type="button" disabled={busy} onClick={recheck}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-field border border-line px-3 text-left"
      >
        <span>Check for app updates</span>
        <span role="status" className={`text-sm ${phase === "available" ? "font-semibold text-primary" : "text-muted"}`}>{STATUS_TEXT[phase]}</span>
      </button>
      {(phase === "available" || phase === "updating") && (
        <button type="button" disabled={busy} onClick={() => void update()} className={`${updateButton} w-full`}>
          {phase === "updating" ? "Updating…" : "Update now"}
        </button>
      )}
      {error && <p role="alert" className="rounded-field bg-danger-bg p-3 text-sm text-danger">{error}</p>}
    </>
  );
}

/**
 * Shown over the tab screens only while an update is waiting: until it is applied, the workout
 * lists and the schedule answer 409 update_required.
 */
export function DatabaseUpdateBanner({ onUpdated = () => window.location.reload() }: { onUpdated?: () => void }) {
  const { phase, error, update } = useDatabaseUpdate();
  if (phase !== "available" && phase !== "updating") return null;
  return (
    <section
      aria-label="App update" className="absolute inset-x-3 z-30 space-y-2 rounded-card bg-surface p-4 shadow-float"
      style={{ bottom: "var(--tabbar-space)" }}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-[15px]">TrainMe needs a quick update. Your workouts and history are kept.</p>
        <button
          type="button" disabled={phase === "updating"} className={`${updateButton} shrink-0`}
          onClick={() => void update().then((done) => { if (done) onUpdated(); })}
        >
          {phase === "updating" ? "Updating…" : "Update now"}
        </button>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </section>
  );
}
