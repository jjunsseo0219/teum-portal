const CACHE_NAME = 'teum-shell-v90';
const SHELL_ASSETS = [
  './',
  './index.html',
  './pledge.html',
  './style.css',
  './widgets.js',
  './bento.js',
  './sync-config.js',
  './sync.js',
  './schedule.js',
  './clubs.js',
  './app.js',
  './manifest.json',
  './assets/icons/icon-192.png?v=2',
  './assets/icons/icon-512.png?v=2',
  './assets/icons/apple-touch-icon.png?v=2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache /api/ calls or config/data files offline-first
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.endsWith('/data.js') ||
    url.pathname.endsWith('/data.json') ||
    url.pathname.endsWith('/config.json') ||
    url.pathname.endsWith('/sources.json')
  ) {
    event.respondWith(
      fetch(req, { cache: 'no-store' }).catch(() => caches.match(req))
    );
    return;
  }

  // Network-first for shell assets so updates apply immediately while keeping offline support
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => undefined);
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (e) {
    payload = { notification: { title: '틈 (Teum)', body: event.data ? event.data.text() : '' } };
  }
  const notif = payload.notification || {};
  const data = payload.data || {};
  const title = notif.title || data.title || '틈 · 일정 알림';
  const body = notif.body || data.body || '다가오는 일정을 확인해 주세요.';
  const targetUrl = data.url || './index.html';
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: './assets/icons/icon-192.png?v=2',
      badge: './assets/icons/icon-192.png?v=2',
      tag: data.tag || 'teum-schedule-reminder',
      data: { url: targetUrl }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || './index.html';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsArr) => {
      for (const client of clientsArr) {
        if (client.url.includes(self.location.origin) && 'focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
