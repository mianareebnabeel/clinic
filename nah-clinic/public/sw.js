/* Naseem Ashraf Clinic — offline service worker (hand-rolled, no build step).
 * Cache-first for the app's own static files (HTML/JS/CSS/font/images) so the
 * app shell loads offline in a plain browser. Supabase / API calls are never
 * cached: they are cross-origin and always go to the network (or fail offline,
 * which the app already handles — localStorage is the working copy).
 * Version the cache name on every release so updates replace old files.
 */
const CACHE = 'nahc-clinic-v2.2.47';
const SHELL = ['./', './index.html'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Only our own files. Supabase (supabase.co) and any other host are untouched.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => {
        // Offline and not cached: serve the app shell for navigations.
        if (req.mode === 'navigate') return caches.match('./index.html');
        throw new Error('offline');
      });
    }),
  );
});
