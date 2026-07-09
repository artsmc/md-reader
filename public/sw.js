// v1 shipped an empty fetch handler (present only to satisfy PWA
// installability checks) with no actual caching. v2 adds a real,
// network-first cache for the app shell so the PWA works offline, while
// still always preferring the network when it's available - this app is
// edited frequently, so a stale cache-first response would hide live edits.
const CACHE_VERSION = 'v6';
const CACHE_NAME = `md-reader-${CACHE_VERSION}`;

const SHELL_URLS = [
  '/',
  '/app.bundle.js',
  '/style.css',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/vendor/marked/marked.umd.js',
  '/vendor/mermaid/mermaid.min.js',
  '/vendor/svg-pan-zoom/svg-pan-zoom.min.js',
  '/vendor/turndown/turndown.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => Promise.all(SHELL_URLS.map((url) => cache.add(url).catch(() => {}))))
      .then(() => self.skipWaiting()),
  );
});

// Clears every cache from a previous version on activate, so bumping
// CACHE_VERSION is all a future change needs to do to bust stale entries.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Only the app shell is cached - /api/*, /assets/* (markdown-referenced
  // files) and everything else always goes straight to the network.
  if (url.origin !== self.location.origin || !SHELL_URLS.includes(url.pathname)) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        const copy = response.clone();
        void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        return response;
      })
      .catch(() => caches.match(request)),
  );
});
