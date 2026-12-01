/* ============================================================
   Math Zen · service worker
   - App shell: network-first  → online reload always shows the
     freshly pushed problems; offline falls back to the cache.
   - Other assets: stale-while-revalidate.
   - The cache name carries a content hash (injected at build
     time), so a new deploy leaves no stale copy behind.
   ============================================================ */
'use strict';

const VERSION = 'e29c20c35237';
const CACHE = 'math-zen-' + VERSION;
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];
const SHELL_URLS = new Set(SHELL.map((u) => new URL(u, self.location).href));

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.all(
        SHELL.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => null)
        )
      )
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

// Network-first: try the network with revalidation, fall back to cache.
async function networkFirst(request, key) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request, { cache: 'no-cache' });
    if (response && (response.ok || response.type === 'opaqueredirect')) {
      cache.put(key || request, response.clone());
    }
    return response;
  } catch (err) {
    const cached =
      (await cache.match(request, { ignoreSearch: true })) ||
      (key ? await cache.match(key) : undefined) ||
      (request.mode === 'navigate' ? await cache.match('./index.html') : undefined);
    if (cached) return cached;
    throw err;
  }
}

// Cache-first for static assets, with a background refresh.
async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  const network = fetch(request)
    .then((response) => {
      if (response && response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);
  return cached || (await network) || Response.error();
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // 동기화(GitHub Gist) 요청은 건드리지 않는다 — 캐시에 남기면 다음 pull이
  // 옛 기록을 돌려주고, 가로채면 토큰이 붙은 요청이 꼬인다.
  if (url.origin !== self.location.origin) return;

  const isShell =
    request.mode === 'navigate' ||
    SHELL_URLS.has(url.origin + url.pathname) ||
    url.pathname.endsWith('/index.html');

  if (isShell) {
    event.respondWith(
      networkFirst(request, url.pathname.endsWith('/index.html') ? './index.html' : undefined)
    );
    return;
  }

  event.respondWith(staleWhileRevalidate(request));
});
