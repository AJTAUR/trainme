"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useWakeLockControl } from "@/components/WakeLockProvider";
import ScreenFrame from "@/components/shell/ScreenFrame";
import { useActiveWorkout } from "@/hooks/useActiveWorkout";
import { deviceTimeZone, useSettings } from "@/hooks/useSettings";
import { errorOf, readApiError } from "@/lib/api/errors";
import type { ExerciseSummary } from "@/lib/exerciseSearch";
import type { ActiveWorkout } from "@/lib/sync/types";
import type { Template } from "@/lib/templates";
import { formatDuration } from "@/lib/timer";
import { primeAudio } from "@/lib/workout/beep";
import { cacheExercises, readCachedExercises, readCachedTemplates, writeCachedTemplates } from "@/lib/workout/offlineCache";
import { DEFAULT_PLAYER_SETTINGS, type PlayerSettings } from "@/lib/workout/player";
import { loadPlayerSettings } from "@/lib/workout/playerSettings";
import { setFlash } from "@/lib/workout/scheduleOn";
import { loggedSetCount, startSession, type ExerciseLookup } from "@/lib/workout/session";
import { Player } from "./Player";

async function fetchExercises(ids: string[]): Promise<ExerciseLookup> {
  if (!ids.length) return {};
  try {
    const res = await fetch(`/api/exercises?ids=${ids.map(encodeURIComponent).join(",")}`);
    if (!res.ok) return readCachedExercises(ids);
    const list = (await res.json()) as ExerciseSummary[];
    const lookup: ExerciseLookup = Object.fromEntries(list.map((e) => [e.id, {
      id: e.id, name: e.name, primaryMuscles: e.primaryMuscles, imageUrls: e.imageUrls, mediaUrl: e.mediaUrl,
    }]));
    cacheExercises(lookup);
    return lookup;
  } catch {
    // Offline: names seen on an earlier start, else snapshots fall back to the exercise id.
    return readCachedExercises(ids);
  }
}

function endedNotice(w: ActiveWorkout): string {
  const ms = Math.max(0, Date.parse(w.session.endedAt ?? w.session.updatedAt) - Date.parse(w.session.startedAt) - w.session.pausedMs);
  return w.session.status === "completed"
    ? `Workout saved: ${loggedSetCount(w)} ${loggedSetCount(w) === 1 ? "set" : "sets"} in ${formatDuration(ms)}.`
    : "Workout saved as abandoned (it does not count toward your streak).";
}

/** /play: resumes the workout in progress, starts `?start=<templateId>`, or lists workouts to start. */
export function PlayerScreen() {
  const router = useRouter();
  const startParam = useSearchParams().get("start");
  const { settings, setSettings } = useSettings();
  const unit = settings?.units ?? "lb";
  const timezone = settings?.timezone;
  const { workout, loaded, storageFailed, staleClosed, begin, apply } = useActiveWorkout();
  const wake = useWakeLockControl();
  const { activate: activateWake, stop: stopWake } = wake;
  const hasWorkout = workout !== null;

  const [player, setPlayer] = useState<PlayerSettings>(DEFAULT_PLAYER_SETTINGS);
  useEffect(() => {
    // Reading what this phone saved is the purpose of this effect (not available while rendering on the server).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPlayer(loadPlayerSettings());
  }, []);
  const restSec = settings?.restDefaultSec ?? DEFAULT_PLAYER_SETTINGS.restSec;

  const saveRest = useCallback(async (n: number) => {
    setSettings((s) => (s ? { ...s, restDefaultSec: n } : s));
    try {
      const res = await fetch("/api/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ restDefaultSec: n }) });
      if (!res.ok) await readApiError(res, "Could not save the rest time.");
    } catch { /* offline: this workout still uses the new value */ }
  }, [setSettings]);

  // Resumed workout (no tap): hold the screen lock. The root provider owns it, so leaving /play does not release it.
  useEffect(() => { if (hasWorkout) activateWake(false); }, [hasWorkout, activateWake]);

  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const autoStarted = useRef(false);

  useEffect(() => {
    if (!loaded || workout) return;
    let cancelled = false;
    fetch("/api/templates")
      .then(async (r) => { if (!r.ok) throw new Error(await readApiError(r, "Could not load workouts.")); return r.json() as Promise<Template[]>; })
      .then((t) => {
        writeCachedTemplates(t);
        if (!cancelled) { setTemplates(t); setLoadError(null); setFromCache(false); }
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        // No signal: the last good list saved on this phone still lets the workout start.
        const cached = readCachedTemplates();
        if (cached) { setTemplates(cached); setFromCache(true); } else setLoadError(errorOf(e, "Could not load workouts. Check your connection."));
      });
    return () => { cancelled = true; };
  }, [loaded, workout]);

  const start = useCallback(async (t: Template, fromTap: boolean) => {
    if (fromTap) { primeAudio(); activateWake(true); }
    setStarting(t.id);
    setNotice(null);
    const lookup = await fetchExercises([...new Set(t.items.map((i) => i.exerciseId))]);
    // The workout's sections are copied into the session here (Phase 2 snapshot); later edits to the saved workout do not touch it.
    begin(startSession(t, lookup, new Date(), timezone ?? deviceTimeZone()));
    setStarting(null);
  }, [begin, activateWake, timezone]);

  // ?start=<templateId>: start once, then drop the param so a reload resumes instead of starting again.
  useEffect(() => {
    if (!startParam || !loaded || autoStarted.current) return;
    if (workout) { autoStarted.current = true; router.replace("/play"); return; }
    if (!templates) return;
    autoStarted.current = true;
    router.replace("/play");
    const t = templates.find((x) => x.id === startParam);
    // Reacting to the URL param once is the intended effect here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (t) void start(t, false); else setNotice("That workout no longer exists.");
  }, [startParam, loaded, workout, templates, router, start]);

  if (!loaded || (!workout && (starting !== null || (startParam && !notice && !loadError)))) {
    return <ScreenFrame title="Workout" closeHref="/workouts" closeIcon="back"><p className="px-4 py-6 text-muted">Loading…</p></ScreenFrame>;
  }

  if (workout) {
    return (
      <Player
        workout={workout} apply={apply} storageFailed={storageFailed} wake={wake} unit={unit}
        settings={{ ...player, restSec }} onSettings={setPlayer} onRestSec={(n) => void saveRest(n)}
        onEnded={(w) => {
          stopWake();
          if (w.session.status === "completed") { setFlash(endedNotice(w)); router.replace("/"); } else { setFlash(endedNotice(w)); router.replace("/workouts"); }
        }}
      />
    );
  }

  return (
    <ScreenFrame title="Start a workout" closeHref="/workouts" closeIcon="back">
      <div className="space-y-4 px-4 py-3">
        {notice && <p role="status" className="rounded-field bg-chip p-3 text-sm">{notice}</p>}
        {staleClosed && !notice && (
          <p role="status" className="rounded-field bg-chip p-3 text-sm text-muted">Your last workout was left open for over 12 hours, so it was saved as abandoned.</p>
        )}
        {storageFailed && <p role="alert" className="rounded-field bg-danger-bg p-3 text-sm font-semibold text-danger">This phone cannot save workouts offline. Keep the screen open until you finish.</p>}
        {fromCache && <p role="status" className="rounded-field bg-chip p-3 text-sm text-muted">You are offline. These workouts were saved on this phone earlier.</p>}
        {loadError && <p role="alert" className="text-danger">{loadError}</p>}
        {templates && templates.length === 0 && <p className="text-muted">No workouts yet. Create one first.</p>}
        <ul className="space-y-3">
          {templates?.map((t) => (
            <li key={t.id} className="flex items-center gap-3 rounded-card bg-surface p-4 shadow-soft">
              <div className="min-w-0 flex-1">
                <div className="truncate text-lg font-semibold">{t.name}</div>
                <div className="text-sm text-muted">{t.items.length} {t.items.length === 1 ? "exercise" : "exercises"}</div>
              </div>
              <button
                type="button" disabled={starting !== null || t.items.length === 0} onClick={() => void start(t, true)}
                className="min-h-12 min-w-24 rounded-field bg-primary px-5 text-lg font-bold text-primary-ink disabled:opacity-50"
              >
                {starting === t.id ? "Starting…" : "Start"}
              </button>
            </li>
          ))}
        </ul>
        <Link href="/workouts" className="flex min-h-12 items-center justify-center rounded-field border border-line bg-surface px-3 font-semibold">Manage workouts</Link>
      </div>
    </ScreenFrame>
  );
}
