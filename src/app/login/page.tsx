"use client";
import { useState, type FormEvent } from "react";
import { DumbbellIcon } from "@/components/icons";
import ScreenFrame from "@/components/shell/ScreenFrame";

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

  const field = "min-h-12 w-full rounded-field border border-line bg-surface px-4 text-base text-ink placeholder:text-muted";
  return (
    <ScreenFrame bare bodyClassName="flex flex-col justify-center">
      <div className="mx-auto flex w-full max-w-sm flex-col gap-6 px-6 py-8">
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-card bg-primary text-primary-ink shadow-soft">
            <DumbbellIcon size={32} />
          </span>
          <h1 className="text-[28px] font-bold tracking-tight">TrainMe</h1>
          <p className="text-[15px] text-muted">Sign in to pick up where you left off.</p>
        </div>
        <form onSubmit={onSubmit} className="flex flex-col gap-3">
          <input name="email" type="email" inputMode="email" autoComplete="username" autoCapitalize="none"
            required placeholder="Email" aria-label="Email" className={field} />
          <input name="password" type="password" autoComplete="current-password"
            required placeholder="Password" aria-label="Password" className={field} />
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <button type="submit" disabled={busy} className="mt-1 min-h-12 rounded-field bg-primary px-4 text-base font-semibold text-primary-ink disabled:opacity-60">
            {busy ? "Signing in..." : "Sign in"}
          </button>
        </form>
      </div>
    </ScreenFrame>
  );
}
