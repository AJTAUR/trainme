"use client";

import { useState, type FormEvent } from "react";
import { PASSWORD_MIN as MIN, newPasswordProblem } from "@/lib/account/passwordRules";

const FAILED = "Could not change the password. Try again in a minute.";
const input = "min-h-11 w-full rounded-lg border border-slate-600 bg-slate-800 px-3 text-base";

/**
 * Change password form (Settings, Account). The values live only in this form's state. The hidden
 * username field lets iOS Keychain / password managers pair the new password with the right login.
 */
export function ChangePassword({ ownerEmail }: { ownerEmail?: string | null }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function send(): Promise<string | null> {
    try {
      const res = await fetch("/api/account/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      if (res.ok) return null;
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (body?.error === "Unauthorized") return "You are signed out. Sign in again, then change your password.";
      return body?.error ?? FAILED;
    } catch {
      return "Could not reach TrainMe. Check your connection and try again.";
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setDone(false);
    const tooWeak = newPasswordProblem(next);
    if (tooWeak) { setError(tooWeak); return; }
    if (next !== confirm) { setError("The two new passwords do not match."); return; }
    setError("");
    setBusy(true);
    const problem = await send();
    setBusy(false);
    if (problem) { setError(problem); return; }
    setCurrent(""); setNext(""); setConfirm(""); setShow(false);
    setDone(true);
  }

  const field = (label: string, value: string, set: (v: string) => void, autoComplete: string) => (
    <label className="block space-y-1 text-sm text-slate-300">
      <span>{label}</span>
      <input
        type={show ? "text" : "password"} autoComplete={autoComplete} autoCapitalize="none" autoCorrect="off" spellCheck={false}
        required value={value} onChange={(e) => set(e.target.value)} className={`${input} text-slate-100`}
      />
    </label>
  );

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="space-y-3">
      <h3 className="text-sm font-semibold">Change password</h3>
      {ownerEmail && (
        <input
          type="email" name="username" autoComplete="username" value={ownerEmail} readOnly tabIndex={-1} aria-hidden="true"
          className="sr-only"
        />
      )}
      {field("Current password", current, setCurrent, "current-password")}
      {field(`New password (at least ${MIN} characters)`, next, setNext, "new-password")}
      {field("Repeat new password", confirm, setConfirm, "new-password")}
      <p className="text-sm text-slate-400">
        You stay signed in here. Other devices stay signed in until their login expires (up to 30 days).
      </p>
      {error && <p role="alert" className="rounded-lg bg-red-900 p-3 text-sm text-red-50">{error}</p>}
      {done && <p role="status" className="rounded-lg bg-slate-800 p-3 text-sm">Password changed.</p>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setShow(!show)} className="min-h-11 rounded-lg border border-slate-600 px-3 text-sm font-semibold">
          {show ? "Hide passwords" : "Show passwords"}
        </button>
        <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-white px-3 text-sm font-semibold text-slate-900 disabled:opacity-60">
          {busy ? "Saving..." : "Change password"}
        </button>
      </div>
    </form>
  );
}
