"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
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
    <div className="pb-24">
      <h1 className="text-xl font-semibold">Workouts</h1>
      {error && <p role="alert" className="mt-4 text-red-400">Could not load workouts.</p>}
      {templates && templates.length === 0 && <p className="mt-4 text-slate-400">No workouts yet.</p>}
      <ul className="mt-3 space-y-2">
        {templates?.map((t) => (
          <li key={t.id}>
            <Link href={`/templates/${t.id}`} className="flex min-h-14 items-center justify-between rounded-lg border border-slate-700 px-3">
              <span className="truncate font-medium">{t.name}</span>
              <span className="text-sm text-slate-400">{t.items.length} {t.items.length === 1 ? "exercise" : "exercises"}</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] left-1/2 z-40 w-full max-w-md -translate-x-1/2 border-t border-slate-700 bg-slate-900 p-3">
        <Link href="/templates/new" className="flex min-h-12 w-full items-center justify-center rounded-lg bg-white font-semibold text-slate-900">
          New workout
        </Link>
      </div>
    </div>
  );
}
