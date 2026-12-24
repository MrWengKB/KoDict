/*
 * 离线支持。
 * - 页面、脚本、样式：先走网络，断网或太慢时用缓存，所以更新会自动到达。
 * - 安装时就存好词头索引；词条分片查过的会留下，全部保存要在页脚点“保存到本机”。
 * - 词典数据（地址带 ?v=...）：先用缓存，因为同一版本的内容不会变。
 */
const CORE = 'kodict-core';
const DATA = 'kodict-data-';
const TIMEOUT_MS = 3000;
const FILES = ['./', 'about.html', 'style.css', 'js/app.js', 'js/search.js', 'js/hangul.js', 'js/labels.js', 'js/deinflect.js', 'js/forms.js', 'data/index.json',
  'manifest.webmanifest', 'favicon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/icon-512-maskable.png'];

self.addEventListener('install', event => event.waitUntil((async () => {
  const core = await caches.open(CORE);
  await core.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
  const { version } = await (await core.match('data/index.json')).json();
  const data = await caches.open(DATA + version);
  for (const f of ['words.txt', 'han.json'].map(f => `data/${f}?v=${version}`)) if (!(await data.match(f))) await data.add(f);
  await self.skipWaiting();
})()));

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  const v = url.searchParams.get('v');
  event.respondWith(v && url.pathname.includes('/data/') ? cacheFirst(req, v) : networkFirst(event));
});

async function cacheFirst(req, v) {
  const cache = await caches.open(DATA + v);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await cache.put(req, res.clone()).catch(() => {});
  return res;
}

async function networkFirst(event) {
  const req = event.request, cache = await caches.open(CORE);
  const net = fetch(req).then(async res => {
    if (res.ok) {
      const copy = res.clone();
      if (req.url.includes('/data/index.json')) await dropOld(res.clone());
      await cache.put(req, copy).catch(() => {});
    }
    return res;
  });
  event.waitUntil(net.catch(() => {}));
  const slow = new Promise(r => setTimeout(r, TIMEOUT_MS));
  const first = await Promise.race([net.catch(() => null), slow]);
  if (first) return first;
  return (await cache.match(req, { ignoreSearch: true })) || net;
}

// 新版词典替换旧版
async function dropOld(res) {
  const { version } = await res.json();
  for (const k of await caches.keys()) if (k.startsWith(DATA) && k !== DATA + version) await caches.delete(k);
}
