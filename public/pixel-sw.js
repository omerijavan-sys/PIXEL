/* PIXEL service worker: shows push notifications and opens the right page when one is tapped. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// The app may be served from a sub-path (GitHub Pages uses /PIXEL/), so app links
// in pushes ("/messages") are resolved against this worker's scope.
const appUrl = (path) => new URL(String(path || "/notifications").replace(/^\/+/, ""), self.registration.scope).href;

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const icon = new URL("favicon.png", self.registration.scope).href;
  const url = appUrl(data.url);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      // Someone already looking at this chat sees the message arrive there.
      if (url.includes("/messages?") && windows.some((client) => client.focused && client.visibilityState === "visible" && client.url === url)) return undefined;
      return self.registration.showNotification(data.title || "PIXEL", {
        body: data.body || "",
        icon,
        badge: icon,
        tag: data.tag || undefined,
        renotify: Boolean(data.tag),
        data: { url },
      });
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || appUrl("/notifications");
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windows) => {
      for (const client of windows) {
        if (client.url.startsWith(self.registration.scope) && "focus" in client) {
          await client.focus();
          if ("navigate" in client) return client.navigate(target).catch(() => undefined);
          return undefined;
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
