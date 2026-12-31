const shell = 'ours-29'
const files = [
  '/',
  '/style.css',
  '/app.js',
  '/scanner.js',
  '/bills.js',
  '/receipts.js',
  '/nearby.js',
  '/leaflet.js',
  '/leaflet.css',
  '/account.js',
  '/passkeys.js',
  '/qr.js',
  '/search.js',
  '/stores.js',
  '/extended.js',
  '/basket.svg',
  '/icon.svg',
  '/dm-sans.woff2',
  '/fraunces.woff2',
  '/manifest.webmanifest',
  '/180.png',
  '/192.png',
  '/512.png',
  '/maskable-192.png',
  '/maskable-512.png',
]
self.addEventListener('install', (event) =>
  event.waitUntil(
    caches
      .open(shell)
      .then((c) => c.addAll(files))
      .then(() => self.skipWaiting()),
  ),
)
self.addEventListener('activate', (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== shell).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  ),
)
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (url.origin === location.origin && files.includes(url.pathname))
    event.respondWith(caches.match(url.pathname).then((hit) => hit || fetch(event.request)))
})
