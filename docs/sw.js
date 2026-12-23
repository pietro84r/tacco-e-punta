// Prima la rete (così gli aggiornamenti arrivano subito), poi la copia salvata.
const CACHE = 'tacco-e-punta';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const r = await fetch(e.request, { cache: 'no-cache' }); // chiede sempre se c'è una versione nuova
      if (r.ok) await cache.put(e.request, r.clone());
      return r;
    } catch { return (await cache.match(e.request)) || Response.error(); }
  })());
});
