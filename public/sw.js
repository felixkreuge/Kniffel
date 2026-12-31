// Minimaler Service Worker: App-Shell offline, Netzwerk zuerst für Seiten.
const CACHE = 'kniffel-v1'
self.addEventListener('install', (e) => { self.skipWaiting() })
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== self.location.origin) return
  if (req.mode === 'navigate') {
    const saved = () => caches.match(req).then((r) => r || caches.match('./'))
    const net = fetch(req).then((r) => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(req, c)) } return r })
    // Schlechtes Netz: nach 2,5 Sekunden mit der gespeicherten App starten statt zu warten
    const slow = new Promise((ok) => setTimeout(ok, 2500)).then(saved).then((r) => r || net)
    e.respondWith(Promise.race([net, slow]).catch(() => saved()))
    return
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(req, c)) } return r })))
})

// ── Push: „Du bist dran“ (verschickt von supabase/functions/push) ──
self.addEventListener('push', (e) => {
  let d = {}
  try { d = e.data.json() } catch { /* leer */ }
  e.waitUntil(self.registration.showNotification(d.title || 'Kniffel', {
    body: d.body || '', tag: d.tag, renotify: !!d.tag, icon: './icon-192.png', badge: './icon-192.png', vibrate: [60, 40, 60], data: { url: d.url || '/' },
  }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = (e.notification.data && e.notification.data.url) || '/'
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    const c = cs.find((x) => x.url.startsWith(self.registration.scope))
    if (!c) return self.clients.openWindow(`${self.registration.scope}#${url}`)
    c.postMessage({ go: url })
    return c.focus()
  }))
})
