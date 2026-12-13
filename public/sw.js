// TEPOD Service Worker：静态资源 cache-first，节目库索引与字幕详情 network-first。
// 缓存键一律用绝对 URL，兼容 GitHub Pages 子路径部署。
const CACHE = 'tepod-v5';
const SCOPE = self.registration.scope;
const SHELL = [
  SCOPE,
  `${SCOPE}index.html`,
  `${SCOPE}favicon.svg`,
  `${SCOPE}manifest.webmanifest`,
  `${SCOPE}icons/icon.svg`,
];
const INDEX_URL = new URL('data/library.json', SCOPE).href;
const DETAILS_PREFIX = new URL('data/episodes/', SCOPE).href;

// 索引与字幕详情：先问网络，拿到最新就用；离线才回退缓存
function isDataRequest(url) {
  return url.href === INDEX_URL || url.href.startsWith(DETAILS_PREFIX);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 导航请求网络优先：hash 路由的入口文档若走缓存优先，发布新版后 PWA 永远停在旧内容。
  // 离线时回退到预缓存入口，内容页仍可正常打开。
  if (request.mode === 'navigate') {
    const shellUrl = `${SCOPE}index.html`;
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(shellUrl, copy));
          }
          return response;
        })
        .catch(async () =>
          (await caches.match(request)) || (await caches.match(shellUrl)) || Response.error()
        )
    );
    return;
  }

  // 音频与任意 Range 请求交回浏览器原生处理：Cache API 不接受 206 响应，
  // 且大文件 clone 会让缓冲和拖动进度卡顿
  if (request.headers.has('range') || url.pathname.endsWith('.mp3')) return;

  // 节目库索引与字幕详情：每次先问网络，拿到最新就用；离线才回退缓存
  if (isDataRequest(url)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || Response.error()))
    );
    return;
  }

  // 导航与静态资源：缓存优先，miss 时请求并回填
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
