self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// No caching — this app is served from localhost and edited frequently.
// The fetch handler's presence is what satisfies PWA installability checks.
self.addEventListener('fetch', () => {});
