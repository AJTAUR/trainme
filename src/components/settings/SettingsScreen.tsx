"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { EnableNotifications } from "@/components/EnableNotifications";
import { ChangePassword } from "@/components/settings/ChangePassword";
import { apiMessage, noteUpdateRequired } from "@/lib/api/errors";
import { DatabaseUpdateRow } from "@/components/settings/DatabaseUpdate";
import { useSyncStatus } from "@/components/SyncProvider";
import { deviceTimeZone, useSettings, type Settings } from "@/hooks/useSettings";
import { clearOfflineShell } from "@/lib/swWarm";
import PageHeader from "@/components/shell/PageHeader";

const UNIT_WARNING =
  "Saved workout weights will be converted and rounded (for example 20 lb becomes 10 kg). Switching back may not return the original numbers. Past workouts keep the unit they were logged in.";
const TZ_WARNING = "Changing your timezone changes what counts as 'today'. Past workouts keep the timezone they were logged in.";
const COMMON_ZONES = [
  "UTC", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu",
  "America/Toronto", "America/Mexico_City", "America/Sao_Paulo", "Europe/London", "Europe/Paris", "Europe/Berlin", "Europe/Madrid",
  "Africa/Johannesburg", "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney", "Pacific/Auckland",
];

const card = "rounded-card bg-surface shadow-soft p-4";
const btn = "min-h-11 rounded-field border border-line px-4 text-sm font-semibold";
const linkRow = "flex min-h-11 items-center rounded-field border border-line px-3";

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={card}>
      <h2 className="mb-3 text-[17px] font-semibold">{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

export function SettingsScreen({ lockSha }: { lockSha: string }) {
  const router = useRouter();
  const { settings, setSettings, ownerEmail } = useSettings();
  const sync = useSyncStatus();
  const [pendingUnit, setPendingUnit] = useState<"lb" | "kg" | null>(null);
  const [tzDraft, setTzDraft] = useState<string | null>(null);
  const [goalDraft, setGoalDraft] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(patch: Partial<Settings>): Promise<boolean> {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) });
      const body = (await res.json().catch(() => null)) as { settings?: Settings; convertedTemplates?: number; error?: string } | null;
      if (!res.ok || !body?.settings) { setError(apiMessage(res.status, body, "Could not save. Try again.")); if (res.status === 409) noteUpdateRequired(); return false; }
      setSettings(body.settings);
      if (patch.units) {
        const n = body.convertedTemplates ?? 0;
        setMessage(`Switched to ${patch.units}. ${n} ${n === 1 ? "workout" : "workouts"} converted.`);
      }
      return true;
    } catch {
      setError("Could not save. Check your connection and retry.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    clearOfflineShell(); // best effort, never throws: saved pages and workouts list leave this phone
    try { await fetch("/api/logout", { method: "POST" }); } catch { /* offline: still leave */ }
    router.replace("/login");
  }

  if (!settings) return <><PageHeader title="Settings" backHref="/" /><p className="px-5 text-muted">Loading…</p></>;
  const tz = tzDraft ?? settings.timezone;
  const tzChanged = tzDraft !== null && tzDraft !== settings.timezone;

  return (
    <>
    <PageHeader title="Settings" backHref="/" />
    <div className="space-y-4 px-4 pb-4">
      {error && <p role="alert" className="rounded-field bg-danger-bg p-3 text-sm text-danger">{error}</p>}
      {message && <p role="status" className="rounded-field bg-chip p-3 text-sm">{message}</p>}

      <Card title="Your goal">
        <label className="block text-sm text-muted" htmlFor="goal">Shown on Today</label>
        <input
          id="goal" value={goalDraft ?? settings.goal ?? ""} onChange={(e) => setGoalDraft(e.target.value)} maxLength={200}
          placeholder="Be able to be more flexible and light" autoComplete="off"
          className="min-h-12 w-full rounded-field border border-line bg-chip px-3 text-base"
        />
        <button
          type="button" disabled={busy || goalDraft === null || goalDraft.trim() === (settings.goal ?? "")}
          onClick={async () => { if (await save({ goal: goalDraft!.trim() || null })) { setGoalDraft(null); setMessage("Goal saved."); } }}
          className={`${btn} w-full disabled:opacity-50`}
        >
          Save goal
        </button>
      </Card>

      <Card title="Units">
        <div role="radiogroup" aria-label="Weight unit" className="grid grid-cols-2 gap-2">
          {(["lb", "kg"] as const).map((u) => (
            <button
              key={u} type="button" role="radio" aria-checked={settings.units === u} disabled={busy}
              onClick={() => { if (u !== settings.units) setPendingUnit(u); }}
              className={`min-h-11 rounded-field border font-semibold ${settings.units === u ? "border-primary bg-primary text-primary-ink" : "border-line"}`}
            >
              {u}
            </button>
          ))}
        </div>
        {pendingUnit && (
          <div role="alertdialog" aria-label="Confirm unit change" className="space-y-3 rounded-field border border-flame bg-rest p-3">
            <p className="text-sm">{UNIT_WARNING}</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className={btn} onClick={() => setPendingUnit(null)}>Cancel</button>
              <button
                type="button" disabled={busy}
                className="min-h-11 rounded-field bg-flame px-4 text-sm font-bold text-white"
                onClick={async () => { const u = pendingUnit; if (await save({ units: u })) setPendingUnit(null); }}
              >
                Convert and switch to {pendingUnit}
              </button>
            </div>
          </div>
        )}
      </Card>

      <Card title="Rest timer">
        <div className="flex min-h-11 items-center justify-between gap-3">
          <span id="auto-rest-label">Auto rest after each set</span>
          <button
            type="button" role="switch" aria-checked={settings.autoRest} aria-label="Auto rest" disabled={busy}
            onClick={() => void save({ autoRest: !settings.autoRest })}
            className={`min-h-11 min-w-16 rounded-full border px-4 font-semibold ${settings.autoRest ? "border-primary bg-primary text-primary-ink" : "border-line"}`}
          >
            {settings.autoRest ? "On" : "Off"}
          </button>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span>Default rest</span>
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Decrease rest" disabled={busy || settings.restDefaultSec <= 10}
              onClick={() => void save({ restDefaultSec: Math.max(10, settings.restDefaultSec - 10) })} className={`${btn} min-w-11`}>-</button>
            <span className="min-w-14 text-center tabular-nums">{settings.restDefaultSec}s</span>
            <button type="button" aria-label="Increase rest" disabled={busy || settings.restDefaultSec >= 600}
              onClick={() => void save({ restDefaultSec: Math.min(600, settings.restDefaultSec + 10) })} className={`${btn} min-w-11`}>+</button>
          </div>
        </div>
      </Card>

      <Card title="Timezone">
        <label className="block text-sm text-muted" htmlFor="tz">Time zone</label>
        <input
          id="tz" list="tz-list" value={tz} onChange={(e) => setTzDraft(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false}
          className="min-h-11 w-full rounded-field border border-line bg-chip px-3"
        />
        <datalist id="tz-list">{COMMON_ZONES.map((z) => <option key={z} value={z} />)}</datalist>
        {tzChanged && <p className="text-sm text-warn">{TZ_WARNING}</p>}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={btn} onClick={() => setTzDraft(deviceTimeZone())}>Use device time zone</button>
          <button
            type="button" disabled={busy || !tzChanged} className={`${btn} disabled:opacity-50`}
            onClick={async () => { if (await save({ timezone: tz })) setTzDraft(null); }}
          >
            Save time zone
          </button>
        </div>
      </Card>

      <Card title="Sync status">
        <p className="text-sm">
          {sync.pending === null || sync.dead === null
            ? "Sync unavailable on this device."
            : `${sync.pending} waiting to sync, ${sync.dead} need attention`}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={btn} onClick={() => void sync.retry()}>Retry sync</button>
          <button type="button" className={btn} onClick={() => void sync.exportDead()}>Export unsynced data</button>
        </div>
      </Card>

      <Card title="Timed-set alerts">
        <EnableNotifications />
      </Card>

      <Card title="Workouts">
        <Link href="/templates" className={linkRow}>Manage workouts</Link>
        <Link href="/" className={linkRow}>Weekly schedule</Link>
      </Card>

      <Card title="Your data">
        <a href="/api/export" download className={linkRow}>Export my data</a>
      </Card>

      <Card title="App updates">
        <DatabaseUpdateRow />
      </Card>

      <Card title="Credits">
        <p className="text-sm text-muted">
          Exercise data: free-exercise-db (public domain, Unlicense), pinned to the commit in exercise-db.lock.json
        </p>
        <code className="block break-all text-xs text-muted">{lockSha}</code>
      </Card>

      <Card title="Account">
        <ChangePassword ownerEmail={ownerEmail} />
        <button type="button" onClick={() => void logout()} className="min-h-11 w-full rounded-field border border-danger font-semibold text-danger">Log out</button>
      </Card>
    </div>
    </>
  );
}
