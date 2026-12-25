"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronRightIcon } from "@/components/icons";
import ScreenFrame from "@/components/shell/ScreenFrame";
import type { Template } from "@/lib/templates";

export default function Page() {
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    fetch("/api/templates")
      .then((r) => { if (!r.ok) throw new Error(); return r.json() as Promise<Template[]>; })
      .then(setTemplates)
      .catch(() => setError(true));
  }, []);

  return (
    <ScreenFrame
      title="Workouts"
      closeHref="/workouts"
      closeIcon="back"
      bottom={
        <Link href="/templates/new" className="flex min-h-12 w-full items-center justify-center rounded-field bg-primary font-semibold text-primary-ink">
          New workout
        </Link>
      }
    >
      <div className="px-4 py-3">
        {error && <p role="alert" className="text-danger">Could not load workouts.</p>}
        {templates && templates.length === 0 && (
          <p className="rounded-card bg-surface p-5 text-center text-muted shadow-soft">No workouts yet.</p>
        )}
        <ul className="space-y-3">
          {templates?.map((t) => (
            <li key={t.id}>
              <Link href={`/templates/${t.id}`} className="flex min-h-16 items-center justify-between gap-3 rounded-card bg-surface px-4 shadow-soft">
                <span className="truncate font-semibold">{t.name}</span>
                <span className="flex shrink-0 items-center gap-1 text-sm text-muted">
                  {t.items.length} {t.items.length === 1 ? "exercise" : "exercises"}
                  <ChevronRightIcon size={18} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </ScreenFrame>
  );
}
