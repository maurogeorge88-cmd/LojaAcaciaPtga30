// Service Worker — PWA + notificações push (ARLS Acácia)
// Não faz cache de requisições (dados sempre frescos do Supabase).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((nomes) => Promise.all(nomes.map((n) => caches.delete(n)))).then(() => self.clients.claim())
  );
});

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { title: 'ARLS Acácia', body: event.data ? event.data.text() : '' }; }
  event.waitUntil(Promise.all([
    self.registration.showNotification(d.title || 'ARLS Acácia', {
      body: d.body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: d.tag || undefined,
      data: { url: d.url || '/' },
    }),
    // app aberto: manda atualizar os alertas na hora
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((lista) => {
      lista.forEach((c) => c.postMessage({ tipo: 'push' }));
    }),
  ]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((lista) => {
      for (const c of lista) { if ('focus' in c) return c.focus(); }
      return self.clients.openWindow(url);
    })
  );
});
