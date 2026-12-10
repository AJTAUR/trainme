import { EXERCISES_KEY, TEMPLATES_KEY } from "@/lib/workout/offlineCache";

/**
 * Page-side messages to the service worker (public/sw.js). Both are best effort and never throw:
 * - warm:  save / and /workout (and their build assets) for offline use if they are not saved yet.
 * - clear: log out; drop the saved pages so the next person on this phone does not see them.
 */
type SwMessage = { type: "warm" | "clear" };

function toReadyWorker(msg: SwMessage) {
  try {
    const sw = typeof navigator === "undefined" ? undefined : navigator.serviceWorker;
    if (!sw?.ready) return;
    sw.ready.then((reg) => reg.active?.postMessage(msg)).catch(() => undefined);
  } catch { /* no service worker support */ }
}

/** Call once after load: with signal, the worker saves the offline app shell in the background. */
export function warmOfflineShell() {
  if (typeof navigator === "undefined" || !navigator.onLine) return;
  toReadyWorker({ type: "warm" });
}

/** Log out hygiene: forget the offline copies of pages and of the workouts list on this phone. */
export function clearOfflineShell() {
  for (const key of [TEMPLATES_KEY, EXERCISES_KEY]) {
    try { localStorage.removeItem(key); } catch { /* storage unavailable */ }
  }
  try {
    const controller = typeof navigator === "undefined" ? null : navigator.serviceWorker?.controller;
    if (controller) controller.postMessage({ type: "clear" });
    else toReadyWorker({ type: "clear" });
  } catch { /* worker gone: nothing cached to clear */ }
}
