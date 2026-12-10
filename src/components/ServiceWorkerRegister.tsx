"use client";

import { useEffect } from "react";
import { warmOfflineData, warmOfflineShell } from "@/lib/swWarm";

/**
 * Registers /sw.js (offline shell, push alerts) in production builds only; dev stays service-worker free.
 * After each full page load with signal (e.g. the first one after signing in) it asks the worker to save
 * / and /workout for offline use, since the worker usually installed on /login while signed out, and
 * saves the workouts list on this phone so Start works offline too.
 */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").then(() => { warmOfflineShell(); void warmOfflineData(); }).catch(() => { /* alerts are best effort */ });
  }, []);
  return null;
}
