// Service Worker do NADIO — instalação como app (PWA) + notificações push.
const CACHE_NAME = 'chatapp-shell-v12'; // v10: canais de TV e diretos
const SHELL_FILES = ['/', '/manifest.json', '/icon-192.png', '/icon-512.png', '/css/app.css', '/js/error-reporter.js', '/js/app.js', '/js/feed.js', '/js/live.js', '/js/channels.js', '/js/audio-rooms.js', '/js/games-extra.js', '/js/rail-safety.js', '/js/updater.js', '/js/icons.js'];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_FILES)).catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

// A app pede para o service worker novo tomar conta logo (botão "Atualizar agora", js/updater.js).
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

// Estratégia simples: tenta a rede primeiro (para não mostrar dados/mensagens
// desatualizados), e só usa a cache como reserva se estiveres offline.
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});

// ==================== NOTIFICAÇÕES PUSH ====================
self.addEventListener('push', (event) => {
  let payload = { title: 'NADIO', body: 'Tens uma mensagem nova.' };
  try { payload = event.data ? event.data.json() : payload; } catch (e) { /* usa o padrão acima */ }
  event.waitUntil(
    self.registration.showNotification(payload.title || 'NADIO', {
      body: payload.body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { chatId: payload.chatId || null },
      tag: payload.chatId || undefined // agrupa notificações da mesma conversa
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsArr) => {
      if (clientsArr.length > 0) return clientsArr[0].focus();
      return self.clients.openWindow('/');
    })
  );
});
