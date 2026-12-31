// Keeps the app and any map you have already looked at available without signal.
const APP = 'app-v23', TILES = 'tiles-v1', SLOPES = 'slopes-v1', MAX_TILES = 1500;
const FILES = ['./', 'index.html', 'style.css', 'icon.svg', 'manifest.webmanifest', 'vendor/leaflet.css', 'vendor/leaflet.js',
  ...['app', 'physics', 'camera', 'detect', 'fit', 'geo', 'store', 'course', 'known', 'upright', 'card', 'plan', 'green', 'live', 'clip', 'reader'].map((f) => `src/${f}.js`)];

self.addEventListener('install', (e) => e.waitUntil(caches.open(APP).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== APP && k !== TILES && k !== SLOPES).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.hostname === 'server.arcgisonline.com') e.respondWith(tile(e.request));
  else if (url.origin === location.origin) e.respondWith(app(e.request, url.pathname.includes('/slopes/') ? SLOPES : APP));
});

async function app(req, store) {
  const c = await caches.open(store);
  try {
    const res = await fetch(req, { signal: AbortSignal.timeout(4000) });
    if (res.ok) c.put(req, res.clone());
    return res;
  } catch {
    return (await c.match(req, { ignoreSearch: true })) || Response.error();
  }
}

async function tile(req) {
  const c = await caches.open(TILES), hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) {
    await c.put(req, res.clone());
    const keys = await c.keys();
    if (keys.length > MAX_TILES) await Promise.all(keys.slice(0, 100).map((k) => c.delete(k)));
  }
  return res;
}
