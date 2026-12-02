const prefix = 'fitquest-preview:' + self.registration.scope + ':shell:';
const current = prefix + RELEASE;
const urls = SHELL.map(path => new URL(path, self.registration.scope).href);
const scope = new URL(self.registration.scope);
const index = new URL('./index.html', scope).href;
const indexPath = new URL(index).pathname;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(current);
    try {
      await cache.addAll(urls.map(url => new Request(url, { cache: 'reload' })));
    } catch (error) {
      await caches.delete(current);
      throw error;
    }
  })());
});

self.addEventListener('message', event => {
  if (event.data === 'activate-preview-update' && event.source?.url.startsWith(self.registration.scope)) self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const previous = (await caches.keys()).filter(name => name.startsWith(prefix) && name !== current);
    for (const expired of previous.slice(0, -1)) await caches.delete(expired);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET') return;
  const entry = request.mode === 'navigate' && url.origin === scope.origin &&
    (url.pathname === scope.pathname || url.pathname === indexPath)
    ? index : urls.includes(url.href) ? url.href : null;
  if (!entry) return;
  event.respondWith((async () => {
    const cache = await caches.open(current);
    return await cache.match(entry) ?? fetch(request);
  })());
});
