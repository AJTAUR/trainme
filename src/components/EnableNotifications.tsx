"use client";

import { useEffect, useState } from "react";

const DENIED_TEXT =
  "Notifications are blocked for TrainMe. To use lock-screen alerts, turn them on in Settings -> Notifications -> TrainMe. Timed sets still work with the in-app sound.";
const IOS_INSTALL_TEXT = "Add TrainMe to your Home Screen first (Share -> Add to Home Screen), then turn on alerts.";
const UNSUPPORTED_TEXT = "This browser doesn't support alerts. Timed sets still work with the in-app sound.";

const btn = "min-h-11 rounded-lg border border-slate-600 px-4 text-sm font-semibold disabled:opacity-50";

function isIos(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}
function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches);
}
function pushSupported(): boolean {
  return "Notification" in window && !!navigator.serviceWorker && "PushManager" in window;
}

function urlBase64ToUint8Array(b64: string): Uint8Array<ArrayBuffer> {
  const padded = (b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function getRegistration(): Promise<ServiceWorkerRegistration> {
  return (await navigator.serviceWorker.getRegistration()) ?? navigator.serviceWorker.register("/sw.js");
}

const post = (url: string, method: string, body?: unknown) =>
  fetch(url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

/** Settings card body: turn lock-screen timed-set alerts on/off and send a test. */
export function EnableNotifications({ vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "" }: { vapidPublicKey?: string }) {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  // Reflect an existing subscription (read-only; never prompts).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!pushSupported() || Notification.permission !== "granted") return;
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = await reg?.pushManager.getSubscription();
        if (!cancelled && sub) setOn(true);
      } catch { /* leave as off */ }
    })();
    return () => { cancelled = true; };
  }, []);

  async function turnOn() {
    setError(""); setMessage("");
    if (isIos() && !isStandalone()) { setMessage(IOS_INSTALL_TEXT); return; }
    if (!pushSupported()) { setMessage(UNSUPPORTED_TEXT); return; }
    setBusy(true);
    try {
      // Must run inside the tap handler: iOS only prompts on a user gesture.
      const permission = await Notification.requestPermission();
      if (permission !== "granted") { setMessage(permission === "denied" ? DENIED_TEXT : "Alerts were not turned on."); return; }
      const reg = await getRegistration();
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) });
      const res = await post("/api/push/subscribe", "POST", sub.toJSON());
      if (!res.ok) {
        await sub.unsubscribe().catch(() => false);
        setError("Could not turn on alerts. Try again later.");
        return;
      }
      setOn(true);
      setMessage("Alerts are on. You'll get a lock-screen alert when a timed set ends.");
    } catch {
      setError("Could not turn on alerts. Try again later.");
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setError(""); setMessage("");
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe().catch(() => false);
        await post("/api/push/subscribe", "DELETE", { endpoint }).catch(() => {});
      }
      setOn(false);
    } catch {
      setError("Could not turn off alerts. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setError(""); setMessage("");
    setBusy(true);
    try {
      const res = await post("/api/push/test", "POST");
      if (res.ok) setMessage("Test alert sent. It should arrive in a few seconds.");
      else if (res.status === 503) setError("Alerts are not set up on the server yet.");
      else if (res.status === 409) setError("No device is subscribed. Turn on alerts first.");
      else setError("Could not send the test alert.");
    } catch {
      setError("Could not send the test alert. Check your connection.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-300">Get an alert on your lock screen when a timed set ends.</p>
      <p className="text-sm font-semibold">{on ? "Alerts on" : "Alerts off"}</p>
      {error && <p role="alert" className="rounded-lg bg-red-900 p-3 text-sm text-red-50">{error}</p>}
      {message && <p role="status" className="rounded-lg bg-slate-800 p-3 text-sm">{message}</p>}
      <div className="grid grid-cols-2 gap-2">
        {on ? (
          <button type="button" className={btn} disabled={busy} onClick={() => void turnOff()}>Turn off</button>
        ) : (
          <button type="button" className={btn} disabled={busy} onClick={() => void turnOn()}>Turn on alerts</button>
        )}
        <button type="button" className={btn} disabled={busy || !on} onClick={() => void sendTest()}>Send test alert</button>
      </div>
    </div>
  );
}
