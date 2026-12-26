// Q Loop Words のオフライン用 Service Worker。js/css/html/アイコンを変えたら VERSION を上げる。
const VERSION = 'v73';
const CACHE = `qloop-words-${VERSION}`;
// 収録音声はファイル名に内容ごとの文字列が付くので、版を上げても消さない
const AUDIO = 'qloop-words-audio';
const isAudio = url => /\/audio\/bundles\/[^/]+\.mp3$/.test(new URL(url).pathname);
const FILES = [
  './', 'index.html', 'privacy.html', 'terms.html', 'manifest.webmanifest',
  'css/style.css', 'css/glass.css', 'js/glass.js', 'js/slide.js', 'js/pickers.js', 'icons/glass-1.svg', 'icons/glass-2.svg', 'icons/glass-3.svg', 'icons/glass-4.svg', 'icons/glass-5.svg', 'icons/glass-6.svg', 'icons/glass-7.svg', 'icons/glass-8.svg', 'icons/glass-9.svg', 'js/app.js', 'js/inapp.js', 'js/install.js', 'js/install-button.js', 'js/store.js', 'js/speech.js', 'js/motion.js', 'js/demo.js',
  'data/vocab.json', 'data/idioms.json', 'audio/bundles/manifest.json',
  'fonts/LINESeedJP-Bold.woff2', 'fonts/LINESeedJP-ExtraBold.woff2',
  'icons/q-loop.svg', 'icons/favicon-32.png', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png',
];
self.addEventListener('install', e => {
  // Cloudflare Pages は *.html を拡張子なしのURLへ転送する。転送された応答はそのままではページ表示に使えないので、作り直して保存する。
  const put = (c, url) => fetch(url, { cache: 'no-cache' }).then(async res => {
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    await c.put(url, res.redirected ? new Response(await res.blob(), { status: res.status, headers: res.headers }) : res);
  });
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(FILES.map(f => put(c, f)))));
});
async function tidy() {
  const old = (await caches.keys()).filter(k => k.startsWith('qloop-words-') && k !== CACHE && k !== AUDIO);
  const audio = await caches.open(AUDIO);
  for (const name of old) { // 前の版に入っていた音声は、移してから消す
    const c = await caches.open(name);
    for (const req of await c.keys()) if (isAudio(req.url)) await audio.put(req, await c.match(req)).catch(() => {});
    await caches.delete(name);
  }
  // 今の一覧にない古い音声は捨てる
  const list = await (await caches.open(CACHE)).match('audio/bundles/manifest.json');
  if (!list) return;
  const used = new Set(Object.values(await list.json()).flatMap(v => Object.values(v).map(x => x.file)));
  for (const req of await audio.keys()) if (!used.has(new URL(req.url).pathname.split('/').pop())) await audio.delete(req);
}
self.addEventListener('activate', e => {
  e.waitUntil(tidy().catch(() => {}).then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.match(req, { ignoreSearch: false }).then(hit => hit || fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(isAudio(req.url) ? AUDIO : CACHE).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => req.mode === 'navigate' ? caches.match('index.html') : Response.error())));
});
