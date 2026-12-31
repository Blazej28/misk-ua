/* MiSKA – service worker: powiadomienia o nowych wiadomościach, licznik na ikonie aplikacji i tryb offline. */

/*
 * Tryb offline: w pamięci urządzenia trzymamy TYLKO pliki programu (strona /offline, skrypty i style /_next/static,
 * ikony) – nigdy odpowiedzi z danymi firm (API, strony panelu). Gdy nie ma internetu, otwarcie dowolnej strony
 * aplikacji pokazuje stronę „Tryb offline” (nagrania, zdjęcia dokumentów, notatki zapisywane w urządzeniu).
 */
const OFFLINE_CACHE = 'misk-offline-v1'
const STATIC_CACHE = 'misk-static-v1'
const OFFLINE_URL = '/offline'
const STATIC_MAX = 400

async function cacheOfflinePage() {
  const cache = await caches.open(OFFLINE_CACHE)
  const res = await fetch(OFFLINE_URL, { cache: 'no-store', credentials: 'omit' })
  if (!res.ok) return
  const html = await res.clone().text()
  const assets = new Set(['/icons/misk-a-192.png'])
  for (const m of html.matchAll(/["'(](\/_next\/static\/[^"')\s]+)/g)) assets.add(m[1].replace(/\\u0026/g, '&'))
  const st = await caches.open(STATIC_CACHE)
  await Promise.all(
    [...assets].map(async u => {
      if (await st.match(u)) return
      const r = await fetch(u).catch(() => null)
      if (r && r.ok) await st.put(u, r)
    }),
  )
  await cache.put(OFFLINE_URL, res)
}

async function trimStatic() {
  const st = await caches.open(STATIC_CACHE)
  const keys = await st.keys()
  for (let i = 0; i < keys.length - STATIC_MAX; i++) await st.delete(keys[i])
}

self.addEventListener('install', event => {
  self.skipWaiting()
  event.waitUntil(cacheOfflinePage().catch(() => {}))
})
self.addEventListener('activate', event =>
  event.waitUntil(
    (async () => {
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable().catch(() => {})
      await self.clients.claim()
    })(),
  ),
)

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'misk-offline-refresh') {
    event.waitUntil(cacheOfflinePage().then(trimStatic).catch(() => {}))
  }
})

self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  // Pliki programu z niezmienną nazwą (hash) – z pamięci, a gdy ich nie ma, z sieci i do pamięci
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      (async () => {
        const st = await caches.open(STATIC_CACHE)
        const hit = await st.match(req)
        if (hit) return hit
        const res = await fetch(req)
        if (res.ok) st.put(req, res.clone()).catch(() => {})
        return res
      })(),
    )
    return
  }
  // Otwarcie strony: zawsze z sieci; tylko gdy sieci nie ma – strona „Tryb offline” z pamięci
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const pre = await event.preloadResponse
          if (pre) return pre
          return await fetch(req)
        } catch (e) {
          const cached = await caches.match(OFFLINE_URL, { cacheName: OFFLINE_CACHE })
          if (!cached) throw e
          // inna strona → przejście na /offline (adres zgadza się wtedy z treścią strony)
          if (url.pathname !== OFFLINE_URL) return Response.redirect(new URL(OFFLINE_URL, self.location.origin).href, 302)
          return cached
        }
      })(),
    )
  }
})

function setBadge(n) {
  try {
    if (n > 0 && self.navigator.setAppBadge) return self.navigator.setAppBadge(n).catch(() => {})
    if (self.navigator.clearAppBadge) return self.navigator.clearAppBadge().catch(() => {})
  } catch (e) {}
  return Promise.resolve()
}

self.addEventListener('push', event => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch (e) {
    data = { title: 'Нове повідомлення', body: event.data ? event.data.text() : '' }
  }
  const hasBadge = typeof data.badge === 'number'
  const badge = hasBadge ? data.badge : 0
  event.waitUntil(
    (async () => {
      if (hasBadge) await setBadge(badge)
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      // okno aplikacji jest na wierzchu – odśwież licznik w aplikacji zamiast dymka
      wins.forEach(c => c.postMessage({ type: 'miska-push', badge }))
      if (data.tag !== 'miska-test' && wins.some(c => c.focused && c.visibilityState === 'visible')) return
      await self.registration.showNotification(data.title || 'Нове повідомлення', {
        body: data.body || '',
        icon: '/icons/misk-a-192.png',
        badge: '/icons/misk-a-192.png',
        tag: data.tag || 'miska-message',
        renotify: true,
        data: { url: data.url || '/messages' },
      })
    })(),
  )
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  // Adres z powiadomienia zawiera firmę (?firma=…) i konkretne miejsce (np. rozmowę) – aplikacja przełączy się na tę firmę.
  const url = new URL((event.notification.data && event.notification.data.url) || '/messages', self.location.origin)
  if (url.origin !== self.location.origin) return
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const c of wins) {
        if (new URL(c.url).origin !== url.origin) continue
        // pełne przejście (nie tylko focus), żeby aplikacja odczytała firmę z adresu
        if ('navigate' in c) {
          const moved = await c.navigate(url.href).catch(() => null)
          if (moved) {
            if ('focus' in moved) await moved.focus().catch(() => {})
            return
          }
        }
        if ('focus' in c) await c.focus().catch(() => {})
        break
      }
      await self.clients.openWindow(url.href)
    })(),
  )
})
