"use client";
import { useState, type FormEvent, type ReactNode } from "react";
import { PASSWORD_MIN as MIN_PASSWORD, newPasswordProblem } from "@/lib/account/passwordRules";
import ScreenFrame from "@/components/shell/ScreenFrame";
import { DB_NOT_CONFIGURED, SIGN_IN_NOT_CONFIGURED } from "@/lib/setup/messages";

type Status = {
  migrated: boolean;
  exercises: number;
  hasOwner: boolean;
  ownerEmailHint: string | null;
  /** An optional SETUP_TOKEN is set in Vercel (told only after a valid proof). */
  tokenConfigured: boolean;
  /** False when no session key can be made, so signing in would fail. */
  signInReady: boolean;
  target: { host: string };
};

const NETWORK_ERROR = "Could not reach TrainMe. Check your signal and try again.";

/**
 * One-time setup for a phone-only deploy (docs/deploy.md): create tables, load exercises,
 * create the owner login. The typed proof (database password or SETUP_TOKEN) lives only in this
 * component's state (never in storage or a URL) and is sent in the x-setup-token header. Steps unlock from the server's
 * status, so a reload resumes where it stopped once it is typed again.
 */
export function SetupScreen() {
  const [proof, setProof] = useState("");
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"" | "status" | "migrate" | "exercises" | "owner" | "reset">("");
  const [done, setDone] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  // "Reset login password" (a login exists): lives only in this component's state, like the proof.
  const [resetPw, setResetPw] = useState("");
  const [resetConfirm, setResetConfirm] = useState("");
  const [showReset, setShowReset] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  async function call(path: string, method: "GET" | "POST", body?: unknown): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
    const res = await fetch(path, {
      method,
      headers: { "x-setup-token": proof, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
    let data: Record<string, unknown> = {};
    try { data = (await res.json()) as Record<string, unknown>; } catch { /* not JSON */ }
    return { ok: res.ok, status: res.status, data };
  }

  /** Loads the status; returns false (with the error shown) when it could not. */
  async function refresh(): Promise<boolean> {
    const r = await call("/api/setup/status", "GET");
    if (r.data.disabled) {
      setStatus(null);
      setError(DB_NOT_CONFIGURED);
      return false;
    }
    if (!r.ok) {
      setStatus(null);
      setError(typeof r.data.error === "string" ? r.data.error : `Something went wrong (${r.status}). Try again.`);
      return false;
    }
    const s = r.data as unknown as Status;
    setStatus(s);
    setEmail((e) => e || s.ownerEmailHint || "");
    return true;
  }

  async function run(kind: typeof busy, fn: () => Promise<void>) {
    setBusy(kind);
    setError("");
    try { await fn(); } catch { setError(NETWORK_ERROR); }
    setBusy("");
  }

  const onProof = (e: FormEvent) => {
    e.preventDefault();
    if (/[^\x20-\x7e]/.test(proof)) { // fetch cannot put these in a header
      setError("This page cannot send some of those characters. Reset your Supabase database password to letters and numbers, update the address in Vercel and redeploy.");
      return;
    }
    void run("status", async () => { await refresh(); });
  };

  const stage = (kind: "migrate" | "exercises") => run(kind, async () => {
    const r = await call(`/api/setup/${kind}`, "POST");
    if (!r.ok) {
      setError(typeof r.data.error === "string" ? r.data.error : `Something went wrong (${r.status}). Try again.`);
      return;
    }
    await refresh();
  });

  const onOwner = (e: FormEvent) => {
    e.preventDefault();
    const tooWeak = newPasswordProblem(password);
    if (tooWeak) { setError(tooWeak); return; }
    if (password !== confirm) { setError("The two passwords do not match."); return; }
    void run("owner", async () => {
      const r = await call("/api/setup/owner", "POST", { email, password });
      if (r.ok) { setPassword(""); setConfirm(""); setDone(true); return; }
      if (r.status === 409) await refresh();
      setError(typeof r.data.error === "string" ? r.data.error : `Something went wrong (${r.status}). Try again.`);
    });
  };

  const onReset = (e: FormEvent) => {
    e.preventDefault();
    setResetDone(false);
    const tooWeak = newPasswordProblem(resetPw);
    if (tooWeak) { setError(tooWeak); return; }
    if (resetPw !== resetConfirm) { setError("The two passwords do not match."); return; }
    void run("reset", async () => {
      const r = await call("/api/setup/reset-password", "POST", { newPassword: resetPw });
      if (r.ok) { setResetPw(""); setResetConfirm(""); setShowReset(false); setResetDone(true); return; }
      setError(typeof r.data.error === "string" ? r.data.error : `Something went wrong (${r.status}). Try again.`);
    });
  };

  const field = "min-h-12 w-full rounded-field border border-line bg-surface px-3 text-base text-ink placeholder:text-muted";
  const button = "min-h-12 w-full rounded-field bg-primary px-4 text-base font-semibold text-primary-ink disabled:bg-line disabled:text-muted";
  const alert = error ? <p role="alert" className="rounded-field border border-danger/30 bg-danger-bg p-3 text-sm text-danger">{error}</p> : null;

  const tokenReminder = status?.tokenConfigured ? (
    <p className="rounded-field border border-flame/30 bg-rest p-3 text-sm text-warn">
      You can now remove the SETUP_TOKEN variable in Vercel. It is no longer needed.
    </p>
  ) : null;

  const signInWarning = status && !status.signInReady
    ? <p className="rounded-field border border-danger/30 bg-danger-bg p-3 text-sm text-danger">{SIGN_IN_NOT_CONFIGURED}</p>
    : null;

  if (done) {
    return (
      <Shell>
        <h1 className="text-2xl font-semibold">Setup complete</h1>
        <p className="text-muted">Your login is ready.</p>
        <p className="text-muted">Setup is finished and this page is now closed.</p>
        <a href="/login" className={`${button} flex items-center justify-center`}>Open the app</a>
        {tokenReminder}
      </Shell>
    );
  }

  if (!status) {
    return (
      <Shell>
        <h1 className="text-2xl font-semibold">Set up TrainMe</h1>
        <p className="text-muted">Step 1. Prove this is your TrainMe.</p>
        <form onSubmit={onProof} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="setup-proof" className="text-sm text-muted">Database password</label>
            <input id="setup-proof" type="password" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              aria-describedby="setup-proof-help" value={proof} onChange={(e) => setProof(e.target.value)} className={field} />
            <p id="setup-proof-help" className="text-sm text-muted">
              The password you set for your Supabase database. (If you set a SETUP_TOKEN in Vercel, you can enter that instead.)
            </p>
          </div>
          {alert}
          <button type="submit" disabled={!proof || busy !== ""} className={button}>
            {busy === "status" ? "Checking..." : "Continue"}
          </button>
        </form>
      </Shell>
    );
  }

  if (status.hasOwner) {
    return (
      <Shell>
        <h1 className="text-2xl font-semibold">Setup is already complete</h1>
        <p className="text-muted">A login already exists. Sign in on the normal page.</p>
        {signInWarning}
        {status.migrated ? (
          <p className="text-sm text-success">Your database is up to date.</p>
        ) : (
          <>
            <p className="text-muted">This version of TrainMe needs a database update. Your workouts are kept.</p>
            <button type="button" onClick={() => void stage("migrate")} disabled={busy !== ""} className={button}>
              {busy === "migrate" ? "Updating database..." : "Update database"}
            </button>
          </>
        )}
        <section className="flex flex-col gap-2 rounded-card bg-surface p-4 shadow-soft">
          <h2 className="font-semibold">Reset login password</h2>
          <p className="text-sm text-muted">Forgot your TrainMe password? Choose a new one here. Your workouts are kept.</p>
          <form onSubmit={onReset} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm text-muted">New password (at least {MIN_PASSWORD} characters)
              <input type={showReset ? "text" : "password"} autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                required value={resetPw} onChange={(e) => setResetPw(e.target.value)} className={field} />
            </label>
            <label className="flex flex-col gap-1 text-sm text-muted">Confirm new password
              <input type={showReset ? "text" : "password"} autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                required value={resetConfirm} onChange={(e) => setResetConfirm(e.target.value)} className={field} />
            </label>
            <button type="button" onClick={() => setShowReset(!showReset)}
              className="min-h-12 w-full rounded-field border border-line px-4 text-base font-semibold text-ink">
              {showReset ? "Hide passwords" : "Show passwords"}
            </button>
            <button type="submit" disabled={busy !== ""} className={button}>
              {busy === "reset" ? "Resetting..." : "Reset login password"}
            </button>
          </form>
          {resetDone && (
            <p role="status" className="rounded-field border border-success/30 bg-success/10 p-3 text-sm text-success">
              Password reset. You can sign in with the new password now.
            </p>
          )}
        </section>
        {alert}
        <a href="/login" className={`${button} flex items-center justify-center`}>Open the app</a>
        {tokenReminder}
      </Shell>
    );
  }

  const canExercises = status.migrated;
  const canOwner = status.migrated && status.exercises > 0 && status.signInReady;
  return (
    <Shell>
      <h1 className="text-2xl font-semibold">Set up TrainMe</h1>
      <section className="flex flex-col gap-2 rounded-card bg-surface p-4 shadow-soft">
        <h2 className="font-semibold">Step 2. Create tables</h2>
        <p className="text-sm text-muted">Database host (check it is your Supabase one):</p>
        <p className="break-all font-mono text-sm text-ink">{status.target.host}</p>
        {status.migrated && <p className="text-sm text-success">Done: tables created.</p>}
        <button type="button" onClick={() => void stage("migrate")} disabled={status.migrated || busy !== ""} className={button}>
          {busy === "migrate" ? "Creating tables..." : "Create tables"}
        </button>
      </section>

      <section className="flex flex-col gap-2 rounded-card bg-surface p-4 shadow-soft">
        <h2 className="font-semibold">Step 3. Load exercises</h2>
        <p className="text-sm text-muted">
          {status.exercises > 0 ? <span className="text-success">Done: {status.exercises} exercises loaded.</span> : "About 870 exercises with pictures. Takes a few seconds."}
        </p>
        <button type="button" onClick={() => void stage("exercises")} disabled={!canExercises || status.exercises > 0 || busy !== ""} className={button}>
          {busy === "exercises" ? "Loading exercises..." : "Load exercises"}
        </button>
      </section>

      <section className="flex flex-col gap-2 rounded-card bg-surface p-4 shadow-soft">
        <h2 className="font-semibold">Step 4. Create your login</h2>
        {signInWarning}
        <form onSubmit={onOwner} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm text-muted">Email
            <input type="email" inputMode="email" autoComplete="username" autoCapitalize="none" required
              value={email} onChange={(e) => setEmail(e.target.value)} disabled={!canOwner} className={field} />
          </label>
          <label className="flex flex-col gap-1 text-sm text-muted">Password (at least {MIN_PASSWORD} characters)
            <input type="password" autoComplete="new-password" required value={password}
              onChange={(e) => setPassword(e.target.value)} disabled={!canOwner} className={field} />
          </label>
          <label className="flex flex-col gap-1 text-sm text-muted">Confirm password
            <input type="password" autoComplete="new-password" required value={confirm}
              onChange={(e) => setConfirm(e.target.value)} disabled={!canOwner} className={field} />
          </label>
          <button type="submit" disabled={!canOwner || busy !== ""} className={button}>
            {busy === "owner" ? "Creating your login..." : "Create my login"}
          </button>
        </form>
      </section>
      {alert}
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <ScreenFrame bare>
      <main className="mx-auto flex w-full max-w-sm flex-col gap-4 px-4 py-6">
        {children}
      </main>
    </ScreenFrame>
  );
}
