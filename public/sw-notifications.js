let unreadNotificationCount = 0;

self.addEventListener('push', (event) => {
  unreadNotificationCount += 1;
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CLEAR_NOTIFICATIONS') {
    unreadNotificationCount = 0;
    self.registration.getNotifications().then((notifications) => {
      notifications.forEach((n) => n.close());
    });
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  unreadNotificationCount = 0;
  self.registration.getNotifications().then((notifications) => {
    notifications.forEach((n) => n.close());
  });

  const rawTarget =
    event.notification.data && typeof event.notification.data.url === 'string'
      ? event.notification.data.url
      : '/';
  const targetUrl = new URL(rawTarget, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({type: 'window', includeUncontrolled: true})
      .then(async (clientList) => {
        const sameOriginClients = clientList.filter(
          (client) => client.url && client.url.startsWith(self.location.origin)
        );
        const preferredClient =
          sameOriginClients.find((c) => c.visibilityState === 'visible') ||
          sameOriginClients[0] ||
          clientList[0];

        if (preferredClient && 'focus' in preferredClient) {
          try {
            const focused = await preferredClient.focus();
            if (focused) {
              return focused;
            }
          } catch {
            // Fall through to openWindow if focusing existing client fails
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
