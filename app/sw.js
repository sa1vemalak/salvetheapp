/* salvetheapp · service worker só para os avisos no celular (server/functions/avisos.js): os pedidos de teste, que só o
   dono do app recebe, e o "uso ilimitado liberado", que vai para o dono da banda.
   Não guarda nada em cache e não mexe no carregamento do app (sem "fetch"): só mostra a notificação que chega e,
   ao tocar nela, abre a tela certa. Registrado pelo painel de admin (admin.html) e pelo app (aviso-conta.js). */
'use strict';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// only a path of this site opens (the text comes from our server, but stay safe)
const destino = l => (typeof l === 'string' && /^\/[\w./#?=&-]*$/.test(l) ? l : '/admin.html#beta');

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { corpo: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(String(d.titulo || 'salvetheapp'), {
    body: String(d.corpo || ''), icon: 'icon-192.png', lang: 'pt-BR',
    tag: d.tag ? String(d.tag) : undefined, data: { link: destino(d.link) },
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const u = new URL(destino(e.notification.data && e.notification.data.link), self.location.origin);
  u.searchParams.set('aviso', String(Date.now()));   // always a fresh load, even when the panel is already open on that tab
  const url = u.href;
  e.waitUntil((async () => {
    if (!u.pathname.startsWith('/admin')) {
      // an alert for the app itself: bring the app that is already open to the front, as it is (never reload it: it may be
      // in the middle of a rehearsal; the alert also shows inside the app); if it is not open, open it
      const app = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
        .find(c => { const x = new URL(c.url); return x.origin === self.location.origin && !x.pathname.startsWith('/admin') && !x.pathname.startsWith('/equipe') && !x.pathname.startsWith('/beta') && !x.pathname.startsWith('/ponte-midi'); });
      if (app) { try { return await app.focus(); } catch {} }
      return self.clients.openWindow(url);
    }
    // reuse only a window already on the admin panel; never the app itself (it may be in the middle of a rehearsal): open a new one
    const abertas = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(c => new URL(c.url).pathname.startsWith('/admin'));
    for (const c of abertas) {
      if (new URL(c.url).origin !== self.location.origin) continue;
      try { const n = 'navigate' in c ? await c.navigate(url) : null; return (n || c).focus(); } catch {}
    }
    return self.clients.openWindow(url);
  })());
});
