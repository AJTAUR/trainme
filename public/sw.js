/* TrainMe service worker: shows timed-set alerts pushed while the app is closed or the phone is locked. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* non-JSON payload */ }
  const title = typeof data.title === "string" && data.title ? data.title : "TrainMe";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body : "",
      tag: typeof data.tag === "string" ? data.tag : "trainme",
      icon: "/icons/icon-192.png",
      renotify: true,
      requireInteraction: false,
      data: { url: typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/workout" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/workout";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const existing = list.find((c) => new URL(c.url).pathname === url) || list[0];
      if (existing) {
        return existing.focus().then((c) => (c && new URL(c.url).pathname !== url && "navigate" in c ? c.navigate(url) : c));
      }
      return self.clients.openWindow(url);
    }),
  );
});
