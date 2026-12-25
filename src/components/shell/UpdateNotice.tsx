"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { CloseIcon } from "@/components/icons";
import { UPDATE_MESSAGE, subscribeUpdateRequired, updateRequiredSnapshot } from "@/lib/api/errors";

/**
 * Shown on the full-screen (frame) routes once any call has answered "update_required": the tab
 * screens have their own banner, these screens have no tab bar. Sits under the top bar so it never
 * covers the notch zone or a bottom button; it can be dismissed.
 */
export default function UpdateNotice() {
  const needed = useSyncExternalStore(subscribeUpdateRequired, updateRequiredSnapshot, () => false);
  const [dismissed, setDismissed] = useState(false);
  if (!needed || dismissed) return null;
  return (
    <section
      role="status" aria-label="App update"
      className="absolute inset-x-3 z-40 flex items-center gap-2 rounded-card bg-surface p-3 pl-4 shadow-float"
      style={{ top: "calc(var(--safe-top) + 64px)" }}
    >
      <p className="min-w-0 flex-1 text-[15px]">{UPDATE_MESSAGE}</p>
      <Link href="/settings" className="flex min-h-11 shrink-0 items-center rounded-field bg-primary px-4 text-sm font-semibold text-primary-ink">Settings</Link>
      <button type="button" onClick={() => setDismissed(true)} aria-label="Dismiss" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-chip"><CloseIcon size={18} /></button>
    </section>
  );
}
