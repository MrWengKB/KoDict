/* 离线支持。骨架阶段还没有词典数据，先不缓存任何内容。 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
