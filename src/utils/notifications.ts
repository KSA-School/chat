export type AppNotificationPermission = NotificationPermission | 'unsupported';

export function getNotificationPermission(): AppNotificationPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<AppNotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

async function getActiveSwRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg?.active) return reg;

    const readyReg = await Promise.race<ServiceWorkerRegistration | null>([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1000)),
    ]);
    if (readyReg?.active) return readyReg;
  } catch {
    // Ignore service worker lookup errors
  }
  return null;
}

let activeUnreadNotificationCount = 0;

export async function clearAllNotifications(): Promise<void> {
  activeUnreadNotificationCount = 0;
  if (typeof window === 'undefined') return;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await getActiveSwRegistration();
      reg?.active?.postMessage({type: 'CLEAR_NOTIFICATIONS'});
      const notifs = await reg?.getNotifications();
      notifs?.forEach((n) => n.close());
    }
  } catch {
    // Ignore clear errors
  }
}

export async function showDiscreetNotification(uniqueKey?: string): Promise<boolean> {
  if (getNotificationPermission() !== 'granted') {
    return false;
  }

  activeUnreadNotificationCount += 1;
  const countLabel =
    activeUnreadNotificationCount > 1 ? ` (${activeUnreadNotificationCount})` : '';
  const uniqueSuffix =
    uniqueKey || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const tag = `photos-update-chat`;
  const title = `Photos${countLabel}`;
  const targetUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/` : '/';
  const options: NotificationOptions & {
    renotify?: boolean;
    vibrate?: number[];
    data?: {url: string};
  } = {
    body: 'New update available',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    renotify: true,
    vibrate: [180, 80, 180],
    data: {url: targetUrl},
  };

  try {
    const registration = await getActiveSwRegistration();
    if (registration && typeof registration.showNotification === 'function') {
      await registration.showNotification(title, options);
      return true;
    }
  } catch {
    // Fall back to window Notification constructor
  }

  try {
    const notif = new Notification(title, {
      body: options.body,
      icon: options.icon,
      tag,
      data: {url: targetUrl},
    });
    notif.onclick = () => {
      try {
        window.focus();
        activeUnreadNotificationCount = 0;
        notif.close();
        if (window.location.pathname !== '/') {
          window.location.assign(targetUrl);
        }
      } catch {
        // Ignore focus errors
      }
    };
    return true;
  } catch {
    return false;
  }
}
