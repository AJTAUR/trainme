"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronRightIcon, DumbbellIcon, LibraryIcon, PlusIcon } from "@/components/icons";
import PageHeader from "@/components/shell/PageHeader";
import type { Template } from "@/lib/templates";

export const WORKOUT_TABS = [
  { id: "upcoming", label: "Upcoming", blurb: "Your saved workouts, ready to start." },
  { id: "extras", label: "Extras", blurb: "Optional workouts for when you want more." },
  { id: "backups", label: "Backups", blurb: "Short sessions for days when time is tight." },
  { id: "completed", label: "Completed", blurb: "Everything you have finished, newest first." },
] as const;
type TabId = (typeof WORKOUT_TABS)[number]["id"];

export default function WorkoutsScreen() {
  const [tab, setTab] = useState<TabId>("upcoming");
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    fetch("/api/templates")
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<Template[]>; })
      .then(setTemplates)
      .catch(() => setError(true));
  }, []);

  const current = WORKOUT_TABS.find((t) => t.id === tab)!;

  return (
    <>
      <PageHeader
        title="Workouts"
        actions={
          <>
            <Link href="/library" aria-label="Exercise library" title="Exercise library" className="flex h-11 w-11 items-center justify-center rounded-full bg-surface text-ink shadow-soft">
              <LibraryIcon size={22} />
            </Link>
            <Link href="/templates/new" aria-label="New workout" className="flex h-11 w-11 items-center justify-center rounded-full bg-primary text-primary-ink shadow-soft">
              <PlusIcon size={22} />
            </Link>
          </>
        }
      />

      <div role="tablist" aria-label="Workout lists" className="mx-4 flex border-b border-line">
        {WORKOUT_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`wtab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="wpanel"
            onClick={() => setTab(t.id)}
            className={`-mb-px min-h-11 flex-1 whitespace-nowrap border-b-2 px-0.5 text-[13px] font-semibold ${
              tab === t.id ? "border-primary text-primary" : "border-transparent text-muted"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="wpanel" aria-labelledby={`wtab-${tab}`} className="space-y-3 px-4 pb-2 pt-4">
        <p className="px-1 text-[15px] text-muted">{current.blurb}</p>

        {tab === "upcoming" && (
          <>
            {error && <p role="alert" className="text-danger">Could not load workouts.</p>}
            {!templates && !error && <p className="px-1 text-muted">Loading…</p>}
            {templates && templates.length === 0 && (
              <div className="rounded-card bg-surface p-6 text-center shadow-soft">
                <p className="font-semibold">No workouts yet</p>
                <p className="mt-1 text-[15px] text-muted">Build your first one and it shows up here.</p>
                <Link href="/templates/new" className="mt-4 inline-flex min-h-12 items-center justify-center rounded-field bg-primary px-6 font-semibold text-primary-ink">
                  New workout
                </Link>
              </div>
            )}
            <ul className="space-y-3">
              {templates?.map((t) => (
                <li key={t.id} className="flex items-center gap-3 rounded-card bg-surface p-3 shadow-soft">
                  <Link href={`/templates/${t.id}`} className="flex min-h-14 min-w-0 flex-1 items-center gap-3">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-field bg-primary/10 text-primary"><DumbbellIcon size={24} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[17px] font-semibold">{t.name}</span>
                      <span className="block text-sm text-muted">{t.items.length} {t.items.length === 1 ? "exercise" : "exercises"}</span>
                    </span>
                    <ChevronRightIcon size={18} className="shrink-0 text-muted" />
                  </Link>
                  <Link
                    href={`/workout?start=${t.id}`}
                    aria-label={`Start ${t.name}`}
                    className="flex min-h-11 shrink-0 items-center rounded-full bg-chip px-4 text-[15px] font-semibold"
                  >
                    Start
                  </Link>
                </li>
              ))}
            </ul>
            {templates && templates.length > 0 && (
              <Link href="/templates" className="flex min-h-11 items-center justify-center text-[15px] font-semibold text-primary">
                Manage workouts
              </Link>
            )}
          </>
        )}

        {tab !== "upcoming" && (
          <div className="rounded-card bg-surface p-6 text-center shadow-soft">
            <p className="font-semibold">Nothing here yet</p>
            <p className="mt-1 text-[15px] text-muted">Empty — coming in the next update.</p>
          </div>
        )}
      </div>
    </>
  );
}
