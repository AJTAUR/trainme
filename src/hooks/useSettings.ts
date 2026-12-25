"use client";

import { useCallback, useEffect, useState } from "react";
import type { Settings } from "@/lib/settingsApi";

export type { Settings };

export const deviceTimeZone = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
};

/**
 * Owner settings from /api/settings, fetched once on mount. `settings` stays null
 * until loaded (or if the request fails) so callers keep their own defaults meanwhile.
 * The device zone is sent only as the first-run fallback the server already applies.
 */
export function useSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  // Kept out of Settings: PUT answers replace `settings` and must not drop it.
  const [ownerEmail, setOwnerEmail] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/settings?tz=${encodeURIComponent(deviceTimeZone())}`);
      if (!res.ok) return;
      const body = (await res.json()) as (Partial<Settings> & { ownerEmail?: unknown }) | null;
      if (body && (body.units === "lb" || body.units === "kg") && typeof body.timezone === "string") {
        const { ownerEmail: email, ...rest } = body;
        setSettings(rest as Settings);
        setOwnerEmail(typeof email === "string" ? email : null);
      }
    } catch {
      // offline: keep whatever we had
    }
  }, []);

  useEffect(() => {
    // Initial load from the server is the purpose of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  return { settings, setSettings, ownerEmail, refresh };
}
