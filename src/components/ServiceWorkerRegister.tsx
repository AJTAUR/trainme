"use client";

import { useEffect } from "react";

/** Registers /sw.js (push alerts) in production builds only; dev stays service-worker free. */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => { /* alerts are best effort */ });
  }, []);
  return null;
}
