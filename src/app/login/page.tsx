"use client";
import { useState, type FormEvent } from "react";

function messageFor(status: number): string {
  if (status === 401) return "Invalid email or password";
  if (status === 429) return "Too many attempts, try again later";
  return "TrainMe has a configuration or server problem. Open /setup.";
}

export default function LoginPage() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget);
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: f.get("email"), password: f.get("password") }),
      });
      if (res.ok) { window.location.assign("/"); return; }
      setError(messageFor(res.status));
    } catch {
      setError("Something went wrong. Try again.");
    }
    setBusy(false);
  }

  const field = "min-h-12 w-full rounded-lg border border-slate-600 bg-slate-800 px-3 text-base text-slate-100 placeholder-slate-400";
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-4 px-4 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <h1 className="text-2xl font-semibold">TrainMe</h1>
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <input name="email" type="email" inputMode="email" autoComplete="username" autoCapitalize="none"
          required placeholder="Email" aria-label="Email" className={field} />
        <input name="password" type="password" autoComplete="current-password"
          required placeholder="Password" aria-label="Password" className={field} />
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button type="submit" disabled={busy} className="min-h-12 rounded-lg bg-white px-4 text-base font-semibold text-slate-900 disabled:opacity-60">
          {busy ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </main>
  );
}
