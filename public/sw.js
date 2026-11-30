// Tableau — service hors connexion : l'application s'ouvre même sans réseau.
// Page : réseau d'abord (pour recevoir les mises à jour), sinon la dernière copie.
// Fichiers de l'app (scripts, styles, icônes) : copie d'abord, sinon réseau.
// Les données en ligne (Supabase) ne passent jamais par ce cache.

// v2 : nouveau logo (les anciennes icônes gardées en copie sont jetées)
const CACHE = 'tableau-v2'
const SCOPE = self.registration.scope

const sameOriginUrls = (html) =>
  [...html.matchAll(/(?:href|src)="([^"#]+)"/g)]
    .map((m) => new URL(m[1], SCOPE).href)
    .filter((u) => u.startsWith(self.location.origin))

async function cachePage(response) {
  const cache = await caches.open(CACHE)
  const html = await response.clone().text()
  const before = await cache.match(SCOPE)
  const newVersion = !before || (await before.text()) !== html
  await cache.put(SCOPE, response)
  const wanted = sameOriginUrls(html)
  await Promise.all(wanted.map((u) => cache.match(u).then((hit) => hit || cache.add(u).catch(() => {}))))
  // Nouvelle version de l'app : on retire les fichiers de l'ancienne. Sinon on garde aussi les modules
  // chargés à la demande (éditeur des documents, lecteur PDF…), pour qu'ils marchent hors connexion.
  if (!newVersion) return
  for (const req of await cache.keys()) {
    if (req.url.includes('/assets/') && !wanted.includes(req.url)) await cache.delete(req)
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const res = await fetch(SCOPE, { cache: 'no-cache' })
        if (res.ok) await cachePage(res)
      } catch {
        /* hors connexion pendant l'installation : la copie se fera plus tard */
      }
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key)
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || url.pathname.includes('/__tableau/')) return

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) cachePage(res.clone()).catch(() => {})
          return res
        })
        .catch(async () => (await caches.match(SCOPE)) || Response.error()),
    )
    return
  }

  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && url.pathname.startsWith(new URL(SCOPE).pathname)) {
            const copy = res.clone()
            caches.open(CACHE).then((c) => c.put(req, copy))
          }
          return res
        }),
    ),
  )
})
