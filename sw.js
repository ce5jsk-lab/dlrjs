/* dlrjs service worker — v12 caches; data and app shell are network-first (bypassing stale caches), cache only when offline.
 * v12: 📈 '전체' 랭킹 탭 표시 개수 제한(100) 해제 — limit 0 = 무제한(조건 충족 전량 표시) — old v11 caches are deleted on activate. */
const SHELL_CACHE = 'dlrjs-shell-v12';
const DATA_CACHE = 'dlrjs-data-v12';
const SHELL = ['./', './index.html', './style.css', './app.js', './waystone.js', './ranking.js',
  './manifest.json', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
  './data/map_mods.json'];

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
  // shell (index.html, app.js, style.css, ...): network first so a new deploy reaches installed PWAs on the next
  // online load; the cached copy is the offline fallback. Navigation requests are fetched as-is (a Request with
  // mode 'navigate' cannot be re-constructed with an init); other assets revalidate through the HTTP cache.
  const fetchOpts = req.mode === 'navigate' ? undefined : { cache: 'no-cache' };
  e.respondWith(fetch(req, fetchOpts).then((res) => {
    if (res && res.ok) {
      const copy = res.clone();
      caches.open(SHELL_CACHE).then((c) => c.put(req, copy)).catch(() => {});
    }
    return res;
  }).catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html'))));
});
