// Service Worker — PWA + notificações push (ARLS Acácia) — v4 (ícone por aviso: Loja ou Arco Real)
// Não faz cache de requisições (dados sempre frescos do Supabase).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((nomes) => Promise.all(nomes.filter((n) => n !== 'arls-abrir').map((n) => caches.delete(n)))).then(() => self.clients.claim())
  );
});

// Guarda o destino ("recado") para o app abrir na tela do aviso. Vale 15 min e é lido uma vez.
const guardarRecado = (tela) =>
  caches.open('arls-abrir').then((c) => c.put('/__abrir', new Response(JSON.stringify({ tela, t: Date.now() })))).catch(() => {});

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { title: 'ARLS Acácia', body: event.data ? event.data.text() : '' }; }
  const telaPush = ((d.url || '').match(/[?&]tela=([^&]+)/) || [])[1];
  event.waitUntil(Promise.all([
    // iPhone nem sempre respeita o destino ao tocar na notificação: já deixa o recado pronto ao chegar
    telaPush ? guardarRecado(telaPush) : Promise.resolve(),
    self.registration.showNotification(d.title || 'ARLS Acácia', {
      body: d.body || '',
      // Arco Real manda a própria logo em d.icon; sem isso fica a logo da Loja
      icon: d.icon || '/icon-192.png',
      badge: d.badge || '/icon-192.png',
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
      // app já aberto: traz para a frente e manda abrir a tela do aviso (ex.: ?tela=comunicados)
      const tela = (url.match(/[?&]tela=([^&]+)/) || [])[1];
      // Recado para o app: alguns celulares (iPhone) abrem o app sem a URL do aviso, então a tela
      // desejada também fica guardada aqui e o app lê ao abrir ou voltar para a frente.
      const guardar = tela ? guardarRecado(tela) : Promise.resolve();
      return guardar.then(() => {
        for (const c of lista) {
          if ('focus' in c) {
            if (tela) c.postMessage({ tipo: 'abrir', tela });
            return c.focus();
          }
        }
        // app fechado: abre direto na tela do aviso
        return self.clients.openWindow(url);
      });
    })
  );
});
