/* dlrjs service worker — app shell cache-first (v2 = new shell), data network-first with HTTP cache bypass. */
const SHELL_CACHE = 'dlrjs-shell-v2';
const DATA_CACHE = 'dlrjs-data-v2';
const SHELL = ['./', './index.html', './style.css', './app.js', './ranking.js',
  './manifest.json', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((k) => k !== SHELL_CACHE && k !== DATA_CACHE).map((k) => caches.delete(k))
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const isData = url.pathname.indexOf('/data/') >= 0;
  if (isData) {
    // Network first, bypassing the HTTP cache (GitHub Pages sends max-age=600): hourly updates must be visible at once.
    // The copy is stored under the path without the ?v=/?t= cache-buster so old versions do not pile up; offline falls back to it.
    const key = url.origin + url.pathname;
    e.respondWith(fetch(req, { cache: 'no-store' }).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(DATA_CACHE).then((c) => c.put(key, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(key).then((hit) => hit || caches.match(req, { ignoreSearch: true }))));
    return;
  }
  // shell: cache first, refresh in background
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
    const copy = res.clone();
    caches.open(SHELL_CACHE).then((c) => c.put(req, copy));
    return res;
  }).catch(() => caches.match('./index.html'))));
});
