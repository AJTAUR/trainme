"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useActiveWorkout } from "@/hooks/useActiveWorkout";
import { deviceTimeZone, useSettings } from "@/hooks/useSettings";
import type { ExerciseSummary } from "@/lib/exerciseSearch";
import type { ActiveWorkout } from "@/lib/sync/types";
import type { Template } from "@/lib/templates";
import { elapsedMs, formatDuration } from "@/lib/timer";
import { primeAudio } from "@/lib/workout/beep";
import { cacheExercises, readCachedExercises, readCachedTemplates, writeCachedTemplates } from "@/lib/workout/offlineCache";
import { loggedSetCount, startSession, type ExerciseLookup } from "@/lib/workout/session";
import { useWakeLockControl } from "@/components/WakeLockProvider";
import ScreenFrame from "@/components/shell/ScreenFrame";
import { Runner } from "./Runner";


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

function summaryOf(w: ActiveWorkout): string {
  const ms = elapsedMs(Date.parse(w.session.startedAt), w.session.pausedMs, Date.parse(w.session.endedAt ?? w.session.updatedAt));
  return w.session.status === "completed"
    ? `Workout saved: ${loggedSetCount(w)} sets in ${formatDuration(ms)}.`
    : "Workout saved as abandoned (it does not count toward your streak).";
}

export type WorkoutScreenProps = {
  /** Rest timer length used until settings load; the owner's setting wins afterwards. */
  restDefaultSec?: number;
  /** Auto-start a rest timer after each set. Off by default; the owner's setting wins once loaded. */
  autoRest?: boolean;
};

/** /workout: resumes the active workout, or lists templates with a big Start each (`?start=<id>` auto-starts). */
export function WorkoutScreen({ restDefaultSec: restDefault = 60, autoRest: autoRestDefault = false }: WorkoutScreenProps) {
  const { settings } = useSettings();
  const restDefaultSec = settings?.restDefaultSec ?? restDefault;
  const autoRest = settings?.autoRest ?? autoRestDefault;
  const timezone = settings?.timezone;
  const router = useRouter();
  const startParam = useSearchParams().get("start");
  const { workout, loaded, storageFailed, staleClosed, begin, apply } = useActiveWorkout();
  const wake = useWakeLockControl();
  const { activate: activateWake, stop: stopWake } = wake;
  const hasWorkout = workout !== null;

  // Resumed workout (no tap): make sure the lock is held. It is owned by the root
  // provider, so leaving this screen does NOT release it; finishing does.
  useEffect(() => { if (hasWorkout) activateWake(false); }, [hasWorkout, activateWake]);
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const autoStarted = useRef(false);

  useEffect(() => {
    if (!loaded || workout) return;
    let cancelled = false;
    fetch("/api/templates")
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<Template[]>; })
      .then((t) => {
        writeCachedTemplates(t);
        if (!cancelled) { setTemplates(t); setLoadError(false); setFromCache(false); }
      })
      .catch(() => {
        if (cancelled) return;
        // No signal: the last good list saved on this phone still lets him start.
        const cached = readCachedTemplates();
        if (cached) { setTemplates(cached); setFromCache(true); } else setLoadError(true);
      });
    return () => { cancelled = true; };
  }, [loaded, workout]);

  const start = useCallback(async (t: Template, fromTap: boolean) => {
    if (fromTap) {
      // Inside the tap: iOS allows audio and the wake-lock video fallback only from a gesture.
      primeAudio();
      activateWake(true);
    }
    setStarting(t.id);
    setNotice(null);
    const lookup = await fetchExercises([...new Set(t.items.map((i) => i.exerciseId))]);
    begin(startSession(t, lookup, new Date(), timezone ?? deviceTimeZone()));
    setStarting(null);
    const body = document.querySelector(".page-body");
    if (body) body.scrollTop = 0;
  }, [begin, activateWake, timezone]);

  // ?start=<templateId> (from Home): start once, then drop the param so a reload resumes instead.
  useEffect(() => {
    if (!startParam || !loaded || autoStarted.current) return;
    if (workout) { autoStarted.current = true; router.replace("/workout"); return; }
    if (!templates) return;
    autoStarted.current = true;
    router.replace("/workout");
    const t = templates.find((x) => x.id === startParam);
    // Reacting to the URL param once is the intended effect here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (t) void start(t, false);
    else setNotice("That workout no longer exists.");
  }, [startParam, loaded, workout, templates, router, start]);

  if (!loaded) return <ScreenFrame title="Workout" closeHref="/workouts" closeIcon="back"><p className="px-4 py-6 text-muted">Loading…</p></ScreenFrame>;

  if (workout) {
    return (
      <Runner
        workout={workout}
        apply={apply}
        storageFailed={storageFailed}
        wake={wake}
        restDefaultSec={restDefaultSec}
        autoRest={autoRest}
        onEnded={(w) => { stopWake(); setNotice(summaryOf(w)); }}
      />
    );
  }

  return (
    <ScreenFrame title="Start a workout" closeHref="/workouts" closeIcon="back">
      <div className="space-y-4 px-4 py-3">
        {notice && <p role="status" className="rounded-field bg-chip p-3 text-sm">{notice}</p>}
        {staleClosed && !notice && (
          <p role="status" className="rounded-field bg-chip p-3 text-sm text-muted">
            Your last workout was left open for over 12 hours, so it was saved as abandoned.
          </p>
        )}
        {storageFailed && (
          <p role="alert" className="rounded-field bg-danger-bg p-3 text-sm font-semibold text-danger">
            This phone cannot save workouts offline. Keep the screen open until you finish.
          </p>
        )}
        {fromCache && (
          <p role="status" className="rounded-field bg-chip p-3 text-sm text-muted">
            You are offline. These workouts were saved on this phone earlier.
          </p>
        )}
        {loadError && <p role="alert" className="text-danger">Could not load workouts. Check your connection.</p>}
        {templates && templates.length === 0 && <p className="text-muted">No workouts yet. Create one first.</p>}
        <ul className="space-y-3">
          {templates?.map((t) => (
            <li key={t.id} className="flex items-center gap-3 rounded-card bg-surface p-4 shadow-soft">
              <div className="min-w-0 flex-1">
                <div className="truncate text-lg font-semibold">{t.name}</div>
                <div className="text-sm text-muted">{t.items.length} {t.items.length === 1 ? "exercise" : "exercises"}</div>
              </div>
              <button
                type="button"
                disabled={starting !== null || t.items.length === 0}
                onClick={() => void start(t, true)}
                className="min-h-12 min-w-24 rounded-field bg-primary px-5 text-lg font-bold text-primary-ink disabled:opacity-50"
              >
                {starting === t.id ? "Starting…" : "Start"}
              </button>
            </li>
          ))}
        </ul>
        <Link href="/templates" className="flex min-h-12 items-center justify-center rounded-field border border-line bg-surface px-3 font-semibold">
          Manage workouts
        </Link>
      </div>
    </ScreenFrame>
  );
}
