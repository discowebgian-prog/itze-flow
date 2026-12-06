// Itzé Flow · service worker SOLO para avisos (notificaciones con la app cerrada).
// No guarda la app en caché: así siempre se ve la última versión publicada.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data.json();
  } catch (_) {}
  e.waitUntil((async () => {
    await self.registration.showNotification(d.title || 'Itzé Flow', {
      body: d.body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url: d.url || '/' },
      tag: d.tag || 'itze-flow-' + Date.now(),
      // Buen día de las 8:00: reemplaza al de ayer y avisa igual (renotify); queda hasta que se cierra
      renotify: !!d.tag,
      requireInteraction: !!d.sticky,
      vibrate: d.vib || d.badge ? [200, 100, 200, 100, 200] : [120, 60, 120],
    });
    // Dueños: numerito del ícono = movimientos de Mary con reservas sin "Visto" ('mov') + otros avisos de Mary
    // que todavía no vieron en la pestaña Equipo ('eq': notas, insumos, habitación lista, tareas, su día).
    // Suma 1 al número que dejó la app (caché 'itze-badge'); al abrir Flow se pone el número exacto
    // (src/lib/movimientos.ts, setIconBadge) y 'eq' vuelve a 0 al entrar a Equipo.
    if (d.badge === 'mov' || d.badge === 'eq') {
      try {
        const c = await caches.open('itze-badge');
        const leer = async (k) => { const r = await c.match(k); return parseInt(r ? await r.text() : '0', 10) || 0; };
        const k = d.badge === 'mov' ? '/__mov' : '/__eq';
        await c.put(k, new Response(String((await leer(k)) + 1)));
        const n = (await leer('/__mov')) + (await leer('/__eq'));
        if (self.navigator.setAppBadge) await self.navigator.setAppBadge(n);
        // Si Flow está abierto, que actualice el puntito de Equipo
        const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        list.forEach((w) => w.postMessage({ tipo: 'badge' }));
      } catch (_) {}
    } else if (d.badge) {
      // Mary: numerito en el ícono con los avisos sin ver (como Limpieza; se borra al abrir)
      try {
        const n = (await self.registration.getNotifications()).length;
        if (self.navigator.setAppBadge) await self.navigator.setAppBadge(n || undefined);
      } catch (_) {}
    }
  })());
});

// Tocar el aviso abre (o trae al frente) la app
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) if ('focus' in c) return c.focus();
      return self.clients.openWindow((e.notification.data && e.notification.data.url) || '/');
    })
  );
});
