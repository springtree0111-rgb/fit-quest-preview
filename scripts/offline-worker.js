const prefix = 'fitquest-preview:' + self.registration.scope + ':shell:';
const current = prefix + RELEASE;
const urls = SHELL.map(path => new URL(path, self.registration.scope).href);
const scope = new URL(self.registration.scope);
const index = new URL('./index.html', scope).href;
const indexPath = new URL(index).pathname;
const installBatchSize = 4;

async function cacheShellAsset(cache, url) {
  const request = new Request(url, { cache: 'reload' });
  try {
    await cache.add(request);
  } catch {
    await cache.add(request);
  }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(current);
    try {
      // A disconnected asset should not discard other downloads already in progress.
      for (let offset = 0; offset < urls.length; offset += installBatchSize) {
        const batch = urls.slice(offset, offset + installBatchSize);
        const results = await Promise.allSettled(batch.map(url => cacheShellAsset(cache, url)));
        const failed = results.findIndex(result => result.status === 'rejected');
        if (failed >= 0) throw new Error('Could not preload ' + new URL(batch[failed]).pathname,
          { cause: results[failed].reason });
      }
    } catch (error) {
      await caches.delete(current);
      throw error;
    }
  })());
});

self.addEventListener('message', event => {
  if (event.data === 'get-preview-build') event.ports[0]?.postMessage(RELEASE);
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
