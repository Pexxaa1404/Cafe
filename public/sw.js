// Minimal Service Worker untuk dukungan install PWA (tanpa cache API agar data selalu live)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
