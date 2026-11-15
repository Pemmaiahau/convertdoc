/* PixelFit service worker. Generated at build time by scripts/postbuild.mjs,
 * which fills in the version string and the precache / on-demand asset lists.
 *
 * Strategy:
 *  - App shell (HTML, CSS, core JS) is precached on install.
 *  - /_astro/* assets are content-hashed → cache-first, cached on first use so
 *    any tool you have opened keeps working offline.
 *  - "Make all tools available offline" (message CACHE_ALL) fetches the rest.
 *  - HTML navigations: network-first with cache fallback, then /offline.
 *  - /api/* is never cached.
 *  - POST /share-target (Web Share Target) stores the files and redirects.
 */
const VERSION = '__VERSION__';
const SHELL = `pf-shell-${VERSION}`;
const RUNTIME = 'pf-runtime';
const SHARE = 'pf-share';
const PRECACHE = __PRECACHE__;
const OPTIONAL = __OPTIONAL__;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('pf-shell-') && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') self.skipWaiting();
  if (data.type === 'CACHE_ALL') {
    const port = event.ports && event.ports[0];
    cacheAll((done, total) => port && port.postMessage({ done, total })).then(
      () => port && port.postMessage({ complete: true }),
      (err) => port && port.postMessage({ error: String(err) }),
    );
  }
  if (data.type === 'OFFLINE_STATUS') {
    const port = event.ports && event.ports[0];
    offlineStatus().then((s) => port && port.postMessage(s));
  }
});

async function cacheAll(onProgress) {
  const cache = await caches.open(RUNTIME);
  const all = OPTIONAL;
  let done = 0;
  // Small concurrency to keep memory bounded on phones.
  const queue = [...all];
  const workers = Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const url = queue.shift();
      if (!(await cache.match(url))) {
        try {
          const res = await fetch(url, { cache: 'no-cache' });
          if (res.ok) await cache.put(url, res);
        } catch (e) {
          /* keep going; report at the end */
        }
      }
      done++;
      onProgress(done, all.length);
    }
  });
  await Promise.all(workers);
}

async function offlineStatus() {
  const cache = await caches.open(RUNTIME);
  let cached = 0;
  for (const url of OPTIONAL) if (await cache.match(url)) cached++;
  return { cached, total: OPTIONAL.length, version: VERSION };
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith(handleShare(req));
    return;
  }
  if (req.method !== 'GET') return;
  if (url.pathname.startsWith('/api/')) return;

  if (url.pathname.startsWith('/_astro/')) {
    event.respondWith(cacheFirst(req));
    return;
  }
  if (req.mode === 'navigate' || req.headers.get('accept')?.includes('text/html')) {
    event.respondWith(networkFirstHtml(req));
    return;
  }
  event.respondWith(staleWhileRevalidate(req));
});

async function cacheFirst(req) {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) {
    const cache = await caches.open(RUNTIME);
    cache.put(req, res.clone());
  }
  return res;
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(RUNTIME);
  const hit = await cache.match(req);
  const network = fetch(req)
    .then((res) => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    })
    .catch(() => undefined);
  return hit || (await network) || Response.error();
}

async function networkFirstHtml(req) {
  const url = new URL(req.url);
  const key = normaliseHtmlKey(url.pathname);
  try {
    const res = await fetch(req);
    if (res.ok) {
      const cache = await caches.open(SHELL);
      cache.put(key, res.clone());
    }
    return res;
  } catch (e) {
    const cached = (await caches.match(key)) || (await caches.match(req));
    if (cached) return cached;
    const offline = await caches.match('/offline');
    return offline || new Response('Offline', { status: 503, headers: { 'content-type': 'text/plain' } });
  }
}

/** /resize-image, /resize-image/ and /resize-image.html all map to one cache key. */
function normaliseHtmlKey(pathname) {
  let p = pathname.replace(/\/$/, '');
  if (p === '') p = '/index';
  if (!p.endsWith('.html')) p += '';
  return p;
}

async function handleShare(req) {
  try {
    const form = await req.formData();
    const files = form.getAll('files').filter((f) => f && typeof f === 'object' && 'size' in f);
    const cache = await caches.open(SHARE);
    const keys = await cache.keys();
    await Promise.all(keys.map((k) => cache.delete(k)));
    await Promise.all(
      files.map((file, i) =>
        cache.put(
          new Request(`/pf-share/${i}`),
          new Response(file, { headers: { 'content-type': file.type || 'application/octet-stream', 'x-file-name': encodeURIComponent(file.name || `shared-${i}`) } }),
        ),
      ),
    );
    return Response.redirect('/share?received=' + files.length, 303);
  } catch (e) {
    return Response.redirect('/share?error=1', 303);
  }
}
