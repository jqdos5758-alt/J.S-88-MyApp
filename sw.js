/* ============================================================
   Service Worker — QRIS kit
   Strategi:
   - HTML    : network-first  (selalu coba versi baru, fallback cache)
   - Aset    : cache-first    (cepat & offline-friendly)
   ============================================================ */

const CACHE = 'qris-v8';   // ← NAIKKAN tiap deploy versi baru

// Shell WAJIB — kalau ada yang gagal, lebih baik install tetap jalan
// dengan cache parsial daripada gagal total.
const SHELL = [
  './',
  './index.html',
  './manifest.json',
  './ikon-192.png',
  './ikon-512.png'
];

// CDN opsional — toleran offline
const CDN = [
  'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js',
  'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js'
];

/* ---------- INSTALL ---------- */
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);

    // Shell: coba total, tapi kalau ada yang 404 tetap lanjut
    await Promise.allSettled(
      SHELL.map((url) => c.add(url).catch((err) => {
        console.warn('[SW] shell gagal:', url, err.message);
      }))
    );

    // CDN: boleh gagal (offline saat install pertama)
    await Promise.allSettled(
      CDN.map((url) => c.add(url).catch((err) => {
        console.warn('[SW] cdn skip:', url, err.message);
      }))
    );

    await self.skipWaiting();
  })());
});

/* ---------- ACTIVATE ---------- */
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

/* ---------- FETCH ---------- */
function isHTMLRequest(req) {
  return req.mode === 'navigate'
      || (req.headers.get('accept') || '').includes('text/html')
      || /\.html?($|\?)/i.test(req.url);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;

  // Skip non-GET & non-http(s) (chrome-extension, data:, dll.)
  if (req.method !== 'GET') return;
  if (!/^https?:/i.test(req.url)) return;

  /* --- HTML: NETWORK-FIRST --- */
  if (isHTMLRequest(req)) {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      } catch {
        return (await caches.match(req))
            || (await caches.match('./index.html'))
            || new Response('Offline & belum ada cache.', {
                 status: 503,
                 headers: { 'Content-Type': 'text/plain; charset=utf-8' }
               });
      }
    })());
    return;
  }

  /* --- ASET LAIN: CACHE-FIRST --- */
  e.respondWith((async () => {
    const hit = await caches.match(req);
    if (hit) return hit;

    try {
      const res = await fetch(req);

      // Cache hanya respons yang aman: OK & bukan opaque
      if (res && res.status === 200 && res.type !== 'opaque') {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    } catch {
      // offline & belum pernah di-cache
      return new Response('', {
        status: 504,
        statusText: 'Offline & tidak ada cache'
      });
    }
  })());
});

/* ---------- PESAN DARI HALAMAN (opsional) ---------- */
// Panggil dari index.html: navigator.serviceWorker.controller?.postMessage('SKIP_WAITING')
self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});
