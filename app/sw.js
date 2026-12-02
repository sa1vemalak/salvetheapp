/* salvetheapp · service worker só para o aviso no celular do dono do app (server/functions/avisos.js).
   Não guarda nada em cache e não mexe no carregamento do app (sem "fetch"): só mostra a notificação que chega e,
   ao tocar nela, abre o painel de admin na aba certa. Registrado pelo painel de admin (admin.html). */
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
    // reuse only a window already on the admin panel; never the app itself (it may be in the middle of a rehearsal): open a new one
    const abertas = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(c => new URL(c.url).pathname.startsWith('/admin'));
    for (const c of abertas) {
      if (new URL(c.url).origin !== self.location.origin) continue;
      try { const n = 'navigate' in c ? await c.navigate(url) : null; return (n || c).focus(); } catch {}
    }
    return self.clients.openWindow(url);
  })());
});
