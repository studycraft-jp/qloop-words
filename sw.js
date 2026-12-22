// Q Loop Words のオフライン用 Service Worker。js/css/html/アイコンを変えたら VERSION を上げる。
const VERSION = 'v38';
const CACHE = `qloop-words-${VERSION}`;
const FILES = [
  './', 'index.html', 'privacy.html', 'terms.html', 'manifest.webmanifest',
  'css/style.css', 'js/app.js', 'js/store.js', 'js/speech.js',
  'data/vocab.json', 'data/idioms.json', 'audio/bundles/manifest.json',
  'fonts/LINESeedJP-Bold.woff2', 'fonts/LINESeedJP-ExtraBold.woff2',
  'icons/q-loop.svg', 'icons/favicon-32.png', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png',
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('qloop-words-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.match(req, { ignoreSearch: false }).then(hit => hit || fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => req.mode === 'navigate' ? caches.match('index.html') : Response.error())));
});
