/*
 * Coopbook offline shell.
 *
 * Pages and app files are fetched network-first, so the next online load after a
 * deploy picks up the new files instead of replaying an old cached app.js. The
 * network fetch revalidates through the browser's cache, so a device that kept
 * the old script cannot replay it. The cache answers when the device is offline.
 * Caches left by older versions of this app are deleted on activate. The cache
 * name is bumped with the deploy that needs it; the script URL stays
 * unversioned, so there is no second version to keep in step.
 */
const CACHE = 'coopbook-v4';
const SHELL = ['./', './index.html', './styles.css', './app.js', './manifest.webmanifest', './icon.svg', './RELEASE-NOTES.md'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE && key.startsWith('coopbook-'))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;


  event.respondWith(
    fetch(request, { cache: 'no-cache' })
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() =>
        caches
          .match(request, { ignoreSearch: true })
          .then((cached) => cached || (request.mode === 'navigate' ? caches.match('./index.html') : null))
          .then((cached) => cached || Response.error()),
      ),
  );
});
